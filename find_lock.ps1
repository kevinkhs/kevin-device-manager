$targetDir = "C:\work\hardware\hys_dashboard\dist"
Get-Process | ForEach-Object {
    try {
        $proc = $_
        $proc.Modules | ForEach-Object {
            if ($_.FileName -like "$targetDir*") {
                Write-Host "Process: $($proc.Name) PID: $($proc.Id) File: $($_.FileName)"
            }
        } catch {}
    } catch {}
}
