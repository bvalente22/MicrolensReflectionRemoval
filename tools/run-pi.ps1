# ----------------------------------------------------------------------------
# MicrolensReflectionRemoval - PixInsight test driver (not shipped)
# ----------------------------------------------------------------------------
# run-pi.ps1 - Released 2026-12-30
# ----------------------------------------------------------------------------
#
# This file is part of MicrolensReflectionRemoval script version 1.0.34
#
# Copyright (c) 2026 Brian Valente
#
# Use of this source code is governed by the MIT License, which can be found
# in the LICENSE file at the root of this distribution.
# ----------------------------------------------------------------------------

<#
.SYNOPSIS
Runs a PJSR script in a NEW, unattended PixInsight instance and reports its
result lines.

.DESCRIPTION
Starts "PixInsight.exe -n --automation-mode --no-focus-stealing --no-splash
-r=<script>,<out>,<args...> --force-exit" (design D9, section 9.4) and keeps
its main window minimized while it runs (the owner, 2026-11-30; -Normal
leaves it as PixInsight shows it). PixInsight has no start-minimized option
(its --minimized refuses to start), and it shows its window normally however
the process was started, so the driver minimizes the window itself, without
activating it, whenever it is visible. The -n
flag always creates a new instance in a free slot, so an instance the owner
has open is never used, and automation mode does not save preferences. The
driver only ever stops the process it started (on timeout). It records the
run time and the peak working set of that process.

The script receives the result file path (Runtime.jsArguments[0]), the
repository root ([1]) and the comma-separated -ScriptArgs ([2] ...), and
writes lines to the result file: "PASS <name>", "FAIL <name>: <reason>",
"INFO <text>", and a last "DONE" line. A console log of the run (including
compile errors) goes next to it with the extension .log, started by
tools/pi-log-begin.js. The driver prints the result file and exits 1 when a
FAIL line is present, the file is missing, or no DONE line was written.
-Before runs a Node script first (the reference of tests/pi).

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/pi/MLRPiTests.js -Before tests/pi/reference.js
powershell -ExecutionPolicy Bypass -File tools/run-pi.ps1 -Script tests/local/run-real.js -ScriptArgs "sirius,factor=8" -Out tests/local/output/sirius/result.txt -TimeoutMinutes 60
#>

param(
   [Parameter( Mandatory = $true )] [string] $Script,
   [string[]] $ScriptArgs = @(),
   [string] $Out = "",
   [string] $Before = "",
   [int] $TimeoutMinutes = 30,
   [string] $PixInsight = "C:\Program Files\PixInsight\bin\PixInsight.exe",
   [switch] $Normal
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$scriptPath = (Resolve-Path (Join-Path $root $Script) -ErrorAction SilentlyContinue)
if ( $null -eq $scriptPath ) { $scriptPath = Resolve-Path $Script }
$scriptPath = $scriptPath.Path
if ( $Out -eq "" )
{
   $base = [System.IO.Path]::GetFileNameWithoutExtension( $scriptPath )
   $dir = Join-Path (Split-Path -Parent $scriptPath) "output"
   New-Item -ItemType Directory -Force $dir | Out-Null
   $Out = Join-Path $dir ($base + "-result.txt")
}
$Out = [System.IO.Path]::GetFullPath( $Out )
# -ScriptArgs "a,b" (one string from powershell -File) or @( "a", "b" )
$ScriptArgs = @( $ScriptArgs | ForEach-Object { $_ -split "," } | Where-Object { $_ -ne "" } )
foreach ( $a in @( $scriptPath, $Out, $root ) )
{
   if ( $a.Contains( "," ) ) { throw "run-pi: paths must not contain commas: $a" }
}
# -Out is the result file: a folder given by mistake is never removed
if ( Test-Path $Out -PathType Container ) { throw "run-pi: -Out is a folder, not a file: $Out" }
if ( Test-Path $Out ) { Remove-Item $Out -Force -Confirm:$false }

if ( $Before -ne "" )
{
   Write-Host "run-pi: node $Before"
   & node (Join-Path $root $Before)
   if ( $LASTEXITCODE -ne 0 ) { throw "run-pi: $Before failed" }
}

$owner = @( Get-Process -Name PixInsight -ErrorAction SilentlyContinue )
Write-Host ("run-pi: " + $owner.Count + " PixInsight instance(s) already running (not touched)")

# PixInsight paths use forward slashes; the -r value is quoted as one argument
$scriptArg = ($scriptPath -replace '\\', '/')
$runArgs = @( $scriptArg, ($Out -replace '\\', '/'), ($root -replace '\\', '/') ) + ($ScriptArgs | ForEach-Object { $_ -replace '\\', '/' })
$run = '"-r=' + ($runArgs -join ',') + '"'
$log = [System.IO.Path]::ChangeExtension( $Out, ".log" )
if ( Test-Path $log ) { Remove-Item $log -Force -Confirm:$false }
$logStart = '"-r=' + ((Join-Path $PSScriptRoot "pi-log-begin.js") -replace '\\', '/') + ',' + ($log -replace '\\', '/') + '"'
$arguments = @( "-n", "--automation-mode", "--no-focus-stealing", "--no-splash", $logStart, $run, "--force-exit" )
Write-Host ("run-pi: " + $PixInsight + " " + ($arguments -join " "))

# minimizes a window without activating it (ShowWindow SW_SHOWMINNOACTIVE)
Add-Type -Namespace MLRRunPi -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow( System.IntPtr hWnd, int nCmdShow );
[DllImport("user32.dll")] public static extern bool IsIconic( System.IntPtr hWnd );
'@

$started = Get-Date
$p = Start-Process -FilePath $PixInsight -ArgumentList $arguments -WindowStyle Minimized -PassThru
$peak = 0
$deadline = $started.AddMinutes( $TimeoutMinutes )
while ( -not $p.HasExited )
{
   try
   {
      $p.Refresh()
      if ( $p.PeakWorkingSet64 -gt $peak ) { $peak = $p.PeakWorkingSet64 }
      $h = $p.MainWindowHandle
      if ( -not $Normal -and $h -ne [System.IntPtr]::Zero -and -not [MLRRunPi.Win]::IsIconic( $h ) )
      {
         [void][MLRRunPi.Win]::ShowWindow( $h, 7 )
      }
   }
   catch {}
   if ( (Get-Date) -gt $deadline )
   {
      Write-Host "run-pi: timeout after $TimeoutMinutes min: stopping the instance this driver started (PID $($p.Id))"
      Stop-Process -Id $p.Id -Force -Confirm:$false
      break
   }
   Start-Sleep -Milliseconds 250
}
$seconds = ((Get-Date) - $started).TotalSeconds
Write-Host ("run-pi: PixInsight PID " + $p.Id + " finished in " + [Math]::Round( $seconds, 1 ) + " s, peak working set " +
            [Math]::Round( $peak/1GB, 2 ) + " GB")

if ( Test-Path $log )
{
   $errors = @( Get-Content $log | Where-Object { $_ -match '\*\*\* |Error|error:|is deprecated' } )
   Write-Host ("run-pi: console log " + $log + " (" + $errors.Count + " lines with errors or deprecated calls)")
   $errors | Select-Object -First 20 | ForEach-Object { Write-Host ("   " + $_) }
}
if ( -not (Test-Path $Out) )
{
   Write-Host "run-pi: no result file $Out"
   exit 1
}
$lines = Get-Content $Out
$lines | ForEach-Object { Write-Host $_ }
$fail = @( $lines | Where-Object { $_ -match '^FAIL ' } ).Count
$pass = @( $lines | Where-Object { $_ -match '^PASS ' } ).Count
$done = @( $lines | Where-Object { $_ -match '^DONE' } ).Count
Write-Host ("run-pi: " + $pass + " PASS, " + $fail + " FAIL" + $(if ( $done -eq 0 ) { ", no DONE line (the script did not finish)" } else { "" }))
Add-Content -Path $Out -Value ("INFO driver: " + [Math]::Round( $seconds, 1 ) + " s, peak working set " + [Math]::Round( $peak/1GB, 2 ) + " GB")
if ( $fail -gt 0 -or $done -eq 0 ) { exit 1 }
exit 0

# ----------------------------------------------------------------------------
# EOF run-pi.ps1 - Released 2026-12-30
