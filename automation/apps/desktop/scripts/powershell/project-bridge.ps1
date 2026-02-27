$ErrorActionPreference = "Stop"

$global:ProjectApp = $null
$script:ConvertFromJsonSupportsDepth = (Get-Command ConvertFrom-Json).Parameters.ContainsKey("Depth")
$script:ComActivationRetryCount = 3
$script:ComActivationRetryDelayMs = 1200
$script:CreatedTaskColor = $null
$script:UpdatedTaskColor = $null

function Write-DiagnosticLog {
  param(
    [Parameter(Mandatory = $true)] [string]$Message,
    [ValidateSet("INFO", "WARN", "ERROR")] [string]$Level = "INFO"
  )

  $timestamp = [DateTime]::UtcNow.ToString("o")
  [Console]::Error.WriteLine("[project-bridge.ps1][$timestamp][$Level] $Message")
}

function Write-JsonResponse {
  param(
    [Parameter(Mandatory = $true)] [int]$Id,
    [Parameter(Mandatory = $true)] [bool]$Ok,
    [string]$Code,
    [string]$Message,
    $Data
  )

  $payload = [ordered]@{
    id = $Id
    ok = $Ok
  }

  if ($Code) { $payload.code = $Code }
  if ($Message) { $payload.message = $Message }
  if ($null -ne $Data) { $payload.data = $Data }

  Write-DiagnosticLog -Message "Sending response id=$Id ok=$Ok code=$Code"
  $json = $payload | ConvertTo-Json -Compress -Depth 12
  [Console]::Out.WriteLine($json)
}

function Get-HResultHex {
  param(
    $Exception
  )

  if ($null -eq $Exception) {
    return $null
  }

  try {
    $hResult = [uint32]$Exception.HResult
    return ("0x{0:X8}" -f $hResult)
  }
  catch {
    return $null
  }
}

function Build-ComActivationErrorMessage {
  param(
    $Exception
  )

  $originalMessage = if ($Exception) { $Exception.Message } else { "Unknown COM activation error" }
  $hResultHex = Get-HResultHex -Exception $Exception

  switch ($hResultHex) {
    "0x80080005" {
      return "Microsoft Project COM server failed to start ($hResultHex / CO_E_SERVER_EXEC_FAILURE). Open Microsoft Project manually once, dismiss any dialogs, close it, and retry. Ensure Aiskadi and Microsoft Project run with the same privilege level. Original error: $originalMessage"
    }
    "0x80040154" {
      return "Microsoft Project COM class is not registered ($hResultHex / REGDB_E_CLASSNOTREG). Verify Microsoft Project desktop is installed for this Windows user. Original error: $originalMessage"
    }
    default {
      $hResultSuffix = if ($hResultHex) { " ($hResultHex)" } else { "" }
      return "Failed to create Microsoft Project COM automation object${hResultSuffix}: $originalMessage"
    }
  }
}

function Ensure-ProjectApp {
  if ($null -eq $global:ProjectApp) {
    $stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
    Write-DiagnosticLog -Message "Creating MSProject.Application COM object"
    $lastException = $null

    for ($attempt = 1; $attempt -le $script:ComActivationRetryCount; $attempt++) {
      try {
        try {
          $active = [System.Runtime.InteropServices.Marshal]::GetActiveObject("MSProject.Application")
          if ($null -ne $active) {
            $global:ProjectApp = $active
            $global:ProjectApp.Visible = $false
            Write-DiagnosticLog -Message "Attached to existing MSProject.Application COM object on attempt $attempt in $($stopwatch.ElapsedMilliseconds)ms"
            break
          }
        }
        catch {
        }

        $global:ProjectApp = New-Object -ComObject "MSProject.Application"
        $global:ProjectApp.Visible = $false
        Write-DiagnosticLog -Message "MSProject.Application COM object ready on attempt $attempt in $($stopwatch.ElapsedMilliseconds)ms"
        break
      }
      catch {
        $lastException = $_.Exception
        $hResultHex = Get-HResultHex -Exception $lastException
        $hResultSuffix = if ($hResultHex) { " hresult=$hResultHex" } else { "" }
        Write-DiagnosticLog -Level "WARN" -Message "MSProject.Application activation attempt $attempt/$($script:ComActivationRetryCount) failed in $($stopwatch.ElapsedMilliseconds)ms${hResultSuffix}: $($lastException.Message)"
        if ($attempt -lt $script:ComActivationRetryCount) {
          Start-Sleep -Milliseconds $script:ComActivationRetryDelayMs
        }
      }
    }

    if ($null -eq $global:ProjectApp) {
      $friendlyMessage = Build-ComActivationErrorMessage -Exception $lastException
      Write-DiagnosticLog -Level "ERROR" -Message "Failed to create MSProject.Application after $($stopwatch.ElapsedMilliseconds)ms: $friendlyMessage"
      throw $friendlyMessage
    }
  }
  else {
    Write-DiagnosticLog -Message "Reusing existing MSProject.Application COM object"
  }
}

function Get-ActiveProject {
  Ensure-ProjectApp
  if ($null -eq $global:ProjectApp.ActiveProject) {
    throw "No active Microsoft Project file is open"
  }
  return $global:ProjectApp.ActiveProject
}

function Find-TaskByUid {
  param(
    [Parameter(Mandatory = $true)]$Project,
    [Parameter(Mandatory = $true)][string]$Uid
  )

  foreach ($task in $Project.Tasks) {
    if ($null -ne $task -and "$($task.UniqueID)" -eq $Uid) {
      return $task
    }
  }

  return $null
}

function Get-OrCreateFallbackSummary {
  param(
    [Parameter(Mandatory = $true)]$Project,
    [Parameter(Mandatory = $true)][string]$Name
  )

  foreach ($task in $Project.Tasks) {
    if ($null -ne $task -and $task.Name -eq $Name -and $task.Summary) {
      return $task
    }
  }

  $created = $Project.Tasks.Add($Name)
  return $created
}

function Convert-RgbToProjectColor {
  param(
    [Parameter(Mandatory = $true)] [int]$Red,
    [Parameter(Mandatory = $true)] [int]$Green,
    [Parameter(Mandatory = $true)] [int]$Blue
  )

  return (($Blue -band 0xFF) * 65536) + (($Green -band 0xFF) * 256) + ($Red -band 0xFF)
}

function Initialize-TaskColors {
  if ($null -eq $script:CreatedTaskColor) {
    # Soft green for newly created tasks.
    $script:CreatedTaskColor = Convert-RgbToProjectColor -Red 76 -Green 175 -Blue 80
  }
  if ($null -eq $script:UpdatedTaskColor) {
    # Soft blue for updated existing tasks.
    $script:UpdatedTaskColor = Convert-RgbToProjectColor -Red 33 -Green 150 -Blue 243
  }
}

function Try-ColorTaskBar {
  param(
    [Parameter(Mandatory = $true)]$Task,
    [Parameter(Mandatory = $true)] [int]$MiddleColor,
    [Parameter(Mandatory = $true)] [string]$Kind
  )

  try {
    $taskId = [int]$Task.ID
    $global:ProjectApp.GanttBarFormatEx(
      $taskId,
      [Type]::Missing,
      [Type]::Missing,
      [Type]::Missing,
      [Type]::Missing,
      [Type]::Missing,
      [Type]::Missing,
      $MiddleColor
    )
  }
  catch {
    Write-DiagnosticLog -Level "WARN" -Message "Failed to set $Kind bar color for task uid=$($Task.UniqueID) id=$($Task.ID): $($_.Exception.Message)"
  }
}

function Convert-ToProjectDate {
  param(
    [AllowNull()] [string]$Value,
    [Parameter(Mandatory = $true)] [string]$FieldName
  )

  if ([string]::IsNullOrWhiteSpace($Value)) {
    return $null
  }

  $trimmed = $Value.Trim()
  $formats = @(
    "yyyy-MM-dd",
    "yyyy/MM/dd",
    "yyyy-MM-ddTHH:mm",
    "yyyy-MM-ddTHH:mm:ss",
    "yyyy-MM-ddTHH:mm:ssK",
    "M/d/yyyy",
    "M/d/yy"
  )
  $styles = [System.Globalization.DateTimeStyles]::AllowWhiteSpaces
  $parsed = [DateTime]::MinValue

  if ([DateTime]::TryParseExact($trimmed, $formats, [System.Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$parsed)) {
    return $parsed
  }

  if ([DateTime]::TryParse($trimmed, [System.Globalization.CultureInfo]::CurrentCulture, $styles, [ref]$parsed)) {
    return $parsed
  }

  if ([DateTime]::TryParse($trimmed, [System.Globalization.CultureInfo]::InvariantCulture, $styles, [ref]$parsed)) {
    return $parsed
  }

  throw "Invalid $FieldName date '$Value'. Expected a valid date (for example: 2026-02-26)."
}

Write-DiagnosticLog -Message "Bridge script started. pid=$PID host=$($Host.Name) powershellVersion=$($PSVersionTable.PSVersion)"

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) {
    Write-DiagnosticLog -Message "StdIn reached EOF. Exiting bridge loop."
    break
  }

  if ([string]::IsNullOrWhiteSpace($line)) {
    continue
  }

  Write-DiagnosticLog -Message "Received raw request line (length=$($line.Length))"
  $request = $null
  try {
    if ($script:ConvertFromJsonSupportsDepth) {
      $request = $line | ConvertFrom-Json -Depth 20
    }
    else {
      $request = $line | ConvertFrom-Json
    }
  }
  catch {
    $preview = $line.Substring(0, [Math]::Min(200, $line.Length))
    Write-DiagnosticLog -Level "WARN" -Message "Failed to parse request JSON: $preview error=$($_.Exception.Message)"
    continue
  }

  $id = [int]$request.id
  $method = "$($request.method)"
  $params = $request.params
  $requestStopwatch = [System.Diagnostics.Stopwatch]::StartNew()
  Write-DiagnosticLog -Message "Dispatch start id=$id method=$method"

  try {
    switch ($method) {
      "health.ping" {
        Ensure-ProjectApp
        Write-JsonResponse -Id $id -Ok $true -Data @{ status = "ok" }
      }

      "project.open" {
        Ensure-ProjectApp
        $mppPath = "$($params.mppPath)"

        if ([string]::IsNullOrWhiteSpace($mppPath)) {
          throw "mppPath is required"
        }

        $global:ProjectApp.FileOpenEx($mppPath)
        Write-JsonResponse -Id $id -Ok $true -Data @{ opened = $mppPath }
      }

      "project.scanStructure" {
        $project = Get-ActiveProject
        $summaryTasks = @()
        $existingTasks = @()

        foreach ($task in $project.Tasks) {
          if ($null -eq $task) {
            continue
          }

          $entry = [ordered]@{
            uid = "$($task.UniqueID)"
            name = "$($task.Name)"
            start = if ($task.Start) { "$($task.Start.ToString('yyyy-MM-dd'))" } else { $null }
            finish = if ($task.Finish) { "$($task.Finish.ToString('yyyy-MM-dd'))" } else { $null }
            resources = if ($task.ResourceNames) { @($task.ResourceNames -split '[,;]' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) } else { @() }
            isSummary = [bool]$task.Summary
          }

          $existingTasks += $entry

          if ($task.Summary) {
            $summaryTasks += [ordered]@{
              uid = "$($task.UniqueID)"
              name = "$($task.Name)"
            }
          }
        }

        Write-JsonResponse -Id $id -Ok $true -Data @{ summaryTasks = $summaryTasks; existingTasks = $existingTasks }
      }

      "project.applyImport" {
        $project = Get-ActiveProject

        $tasks = @($params.tasks)
        $placementPlan = @($params.placementPlan)

        $planByCandidate = @{}
        foreach ($item in $placementPlan) {
          $planByCandidate["$($item.candidateId)"] = "$($item.parentSummaryUid)"
        }

        $fallbackSummary = Get-OrCreateFallbackSummary -Project $project -Name "Imported Tasks"

        $results = @()

        foreach ($taskData in $tasks) {
          $candidateId = "$($taskData.candidateId)"
          $name = "$($taskData.name)"

          if ([string]::IsNullOrWhiteSpace($name)) {
            $results += [ordered]@{
              candidateId = $candidateId
              action = "skip"
              message = "Missing name"
            }
            continue
          }

          try {
            $parentUid = $planByCandidate[$candidateId]
            $parentTask = $null
            $taskWarnings = @()
            $updateTargetUid = "$($taskData.updateTargetUid)"

            if (-not [string]::IsNullOrWhiteSpace($updateTargetUid)) {
              Initialize-TaskColors
              $existingTask = Find-TaskByUid -Project $project -Uid $updateTargetUid
              if ($null -eq $existingTask) {
                throw "Update target task with uid '$updateTargetUid' was not found."
              }

              $existingTask.Name = $name

              if ($taskData.start) {
                $startRaw = "$($taskData.start)"
                try {
                  $startDate = Convert-ToProjectDate -Value $startRaw -FieldName "start"
                  if ($null -ne $startDate) {
                    $existingTask.Start = $startDate
                  }
                }
                catch {
                  $taskWarnings += "start not applied ($startRaw): $($_.Exception.Message)"
                }
              }
              if ($taskData.finish) {
                $finishRaw = "$($taskData.finish)"
                try {
                  $finishDate = Convert-ToProjectDate -Value $finishRaw -FieldName "finish"
                  if ($null -ne $finishDate) {
                    $existingTask.Finish = $finishDate
                  }
                }
                catch {
                  $taskWarnings += "finish not applied ($finishRaw): $($_.Exception.Message)"
                }
              }

              $resources = @($taskData.resources | ForEach-Object { "$_".Trim() } | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
              if ($resources.Count -gt 0) {
                $existingTask.ResourceNames = ($resources -join ";")
              }
              elseif ($null -ne $taskData.resources) {
                $existingTask.ResourceNames = ""
              }

              try {
                $existingTask.Flag19 = $true
                $existingTask.Flag20 = $false
              }
              catch {
              }
              Try-ColorTaskBar -Task $existingTask -MiddleColor $script:UpdatedTaskColor -Kind "updated"

              $resultMessage = "Task updated"
              if ($taskWarnings.Count -gt 0) {
                $resultMessage = "Task updated with warnings: $($taskWarnings -join '; ')"
              }

              $results += [ordered]@{
                candidateId = $candidateId
                action = "update"
                projectTaskUid = "$($existingTask.UniqueID)"
                message = $resultMessage
              }
              continue
            }

            if ($parentUid -and $parentUid -ne "__IMPORTED_TASKS__") {
              $parentTask = Find-TaskByUid -Project $project -Uid $parentUid
            }

            if ($null -eq $parentTask) {
              $parentTask = $fallbackSummary
            }

            $insertAfter = [int]$parentTask.ID
            $newTask = $project.Tasks.Add($name, $insertAfter + 1)

            try {
              $newTask.OutlineIndent()
            }
            catch {
            }

            if ($taskData.start) {
              $startRaw = "$($taskData.start)"
              try {
                $startDate = Convert-ToProjectDate -Value $startRaw -FieldName "start"
                if ($null -ne $startDate) {
                  $newTask.Start = $startDate
                }
              }
              catch {
                $taskWarnings += "start not applied ($startRaw): $($_.Exception.Message)"
              }
            }
            if ($taskData.finish) {
              $finishRaw = "$($taskData.finish)"
              try {
                $finishDate = Convert-ToProjectDate -Value $finishRaw -FieldName "finish"
                if ($null -ne $finishDate) {
                  $newTask.Finish = $finishDate
                }
              }
              catch {
                $taskWarnings += "finish not applied ($finishRaw): $($_.Exception.Message)"
              }
            }

            $resources = @($taskData.resources | ForEach-Object { "$_".Trim() } | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
            if ($resources.Count -gt 0) {
              $newTask.ResourceNames = ($resources -join ";")
            }

            try {
              $newTask.Flag20 = $true
              $newTask.Flag19 = $false
            }
            catch {
            }
            Initialize-TaskColors
            Try-ColorTaskBar -Task $newTask -MiddleColor $script:CreatedTaskColor -Kind "created"

            $resultMessage = "Task created"
            if ($taskWarnings.Count -gt 0) {
              $resultMessage = "Task created with warnings: $($taskWarnings -join '; ')"
            }

            $results += [ordered]@{
              candidateId = $candidateId
              action = "create"
              projectTaskUid = "$($newTask.UniqueID)"
              message = $resultMessage
            }
          }
          catch {
            $results += [ordered]@{
              candidateId = $candidateId
              action = "error"
              message = "$($_.Exception.Message)"
            }
          }
        }

        Write-JsonResponse -Id $id -Ok $true -Data $results
      }

      "project.saveAndClose" {
        $null = Get-ActiveProject
        $global:ProjectApp.FileSave()

        try {
          $global:ProjectApp.FileCloseAllEx(0)
        }
        catch {
        }

        Write-JsonResponse -Id $id -Ok $true -Data @{ saved = $true }
      }

      "project.abort" {
        try {
          Ensure-ProjectApp
          $global:ProjectApp.FileCloseAllEx(0)
        }
        catch {
        }

        Write-JsonResponse -Id $id -Ok $true -Data @{ aborted = $true }
      }

      default {
        Write-JsonResponse -Id $id -Ok $false -Code "METHOD_NOT_FOUND" -Message "Unknown method: $method"
      }
    }

    Write-DiagnosticLog -Message "Dispatch success id=$id method=$method elapsedMs=$($requestStopwatch.ElapsedMilliseconds)"
  }
  catch {
    $message = $_.Exception.Message
    $code = "RPC_ERROR"

    if ($message -match "COM") {
      $code = "COM_NOT_AVAILABLE"
    }

    Write-DiagnosticLog -Level "ERROR" -Message "Dispatch failed id=$id method=$method elapsedMs=$($requestStopwatch.ElapsedMilliseconds) code=$code message=$message"
    Write-JsonResponse -Id $id -Ok $false -Code $code -Message $message
  }
}
