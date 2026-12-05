[CmdletBinding()]
param(
    [string]$Root = 'D:\CineIsle',
    [string]$SdkPackage,
    [string]$RemoteDeviceId,
    [switch]$BluetoothAudio
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$version = '1.0.4370.26'
$digest = '1c0dacac84b70109b3fd42f90c53a0ba942abc3a87590d7a4e0ccd86e4a06cf4'
$dir = Join-Path $Root 'TV'
$exe = Join-Path $dir 'CineIsleTV.exe'
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$work = Join-Path $env:TEMP ('cineisle-tv-' + [guid]::NewGuid())
$task = 'CineIsle-TV'
New-Item -ItemType Directory $work | Out-Null
try {
    if (!$SdkPackage) {
        $SdkPackage = Join-Path $work 'sdk.nupkg'
        Invoke-WebRequest -UseBasicParsing "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $SdkPackage
    }
    if ((Get-FileHash $SdkPackage).Hash -ne $digest) { throw 'WebView2 SDK checksum mismatch' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($SdkPackage, "$work\sdk")
    $libs = "$work\sdk\lib\net462"
    $compiler = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $icon = Join-Path $PSScriptRoot '..\..\..\public\cineisle.ico'
    & $compiler /nologo /warnaserror /target:winexe /platform:x64 /optimize+ /codepage:65001 "/win32icon:$icon" "/out:$work\CineIsleTV.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll "/r:$libs\Microsoft.Web.WebView2.Core.dll" "/r:$libs\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\CineIsleTV.cs"
    if ($LASTEXITCODE) { throw 'CineIsle TV build failed' }
    New-Item -ItemType Directory -Force $dir | Out-Null
    $current = Get-Process CineIsleTV -ErrorAction SilentlyContinue | Where-Object Path -eq $exe
    foreach ($proc in $current) {
        $requested = $proc.CloseMainWindow()
        if ($requested -and $proc.WaitForExit(5000)) { continue }
        $managed = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
        if ($managed.State -eq 'Running' -and $managed.Actions.Execute -eq $exe) {
            Stop-ScheduledTask -TaskName $task
        }
        if (!$proc.WaitForExit(5000)) { throw 'Please close CineIsle TV and run setup again.' }
    }
    Copy-Item "$work\CineIsleTV.exe","$libs\Microsoft.Web.WebView2.Core.dll","$libs\Microsoft.Web.WebView2.WinForms.dll","$work\sdk\runtimes\win-x64\native\WebView2Loader.dll","$work\sdk\LICENSE.txt","$work\sdk\NOTICE.txt" $dir -Force
    if ($BluetoothAudio) { New-Item -ItemType File -Force "$dir\bluetooth-audio" | Out-Null }
    & icacls.exe $dir /grant:r ("*" + $user.User.Value + ':(OI)(CI)RX') | Out-Null
    if ($LASTEXITCODE) { throw 'Failed to grant desktop user read access' }
} finally { Remove-Item -LiteralPath $work -Recurse -Force }

$action = New-ScheduledTaskAction -Execute $exe -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
$principal = New-ScheduledTaskPrincipal -UserId $user.Name -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in [Environment]::GetFolderPath('DesktopDirectory'),[Environment]::GetFolderPath('Programs')) {
    $link = $shell.CreateShortcut((Join-Path $folder 'CineIsle TV.lnk'))
    $link.TargetPath = $exe
    $link.Hotkey = ''
    $link.WorkingDirectory = $dir
    $link.IconLocation = "$exe,0"
    $link.Save()
}

if ($RemoteDeviceId) {
    $config = Join-Path $env:APPDATA 'RemoteBuddy\config.json'
    $buddyTask = 'CineIsle-RemoteBuddy'
    $buddy = Get-ScheduledTask -TaskName $buddyTask
    $active = $buddy.State -eq 'Running'
    try {
        if ($active) {
            Stop-ScheduledTask -TaskName $buddyTask
            for ($i = 0; $i -lt 30 -and (Get-Process 'RemoteBuddy.App' -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 200 }
            if (Get-Process 'RemoteBuddy.App' -ErrorAction SilentlyContinue) { throw 'Remote Buddy is still running.' }
        }
        $c = Get-Content -Raw -Encoding UTF8 $config | ConvertFrom-Json
        $device = $c.Devices | Where-Object Id -eq $RemoteDeviceId | Select-Object -First 1
        $mapping = $device.Mappings | Where-Object Button -eq 'YouTube' | Select-Object -First 1
        if (!$mapping) { throw 'The selected remote has no YouTube mapping.' }
        $mapping.SingleClick = @{Action='CustomShortcut'; Shortcut='Ctrl+Alt+F10'}
        $profiles = @($device.ApplicationButtonProfiles | Where-Object { $_ })
        $tvProfile = $profiles | Where-Object ExecutablePath -eq $exe | Select-Object -First 1
        if (!$tvProfile) {
            $tvProfile = [pscustomobject]@{ExecutablePath=$exe; Overrides=@()}
            $device | Add-Member -Force -NotePropertyName ApplicationButtonProfiles -NotePropertyValue ($profiles + @($tvProfile))
        }
        foreach ($pair in @{Input='F';Netflix='E'}.GetEnumerator()) {
            $binding = $tvProfile.Overrides | Where-Object Button -eq $pair.Key | Select-Object -First 1
            if (!$binding) {
                $binding = [pscustomobject]@{Button=$pair.Key}
                $tvProfile.Overrides = @($tvProfile.Overrides | Where-Object { $_ }) + @($binding)
            }
            $binding | Add-Member -Force -NotePropertyName SingleClick -NotePropertyValue @{Action='CustomShortcut'; Shortcut=$pair.Value}
        }
        $temp = "$config.cineisle.tmp"
        [IO.File]::WriteAllText($temp, ($c | ConvertTo-Json -Depth 64), [Text.UTF8Encoding]::new($false))
        [IO.File]::Replace($temp, $config, "$config.before-cineisle-tv")
    } finally { if ($active) { Start-ScheduledTask -TaskName $buddyTask } }
}
Start-ScheduledTask -TaskName $task
