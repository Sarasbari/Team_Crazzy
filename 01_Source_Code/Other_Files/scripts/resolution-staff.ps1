param([string]$Person, [switch]$Initialize, [switch]$AllDepartments, [switch]$Verify)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') {throw "Staff credentials require the Windows account used during setup."}
if ($Initialize -and $PSVersionTable.PSVersion -lt [version]'7.2') {
    throw 'Initial setup requires PowerShell 7.2 or later. For existing accounts, run the script with the staff name only.'
}
function Read-NivaranStaffKey([string]$Encrypted) {
    $secure = ConvertTo-SecureString -String $Encrypted
    return [pscredential]::new('staff', $secure).GetNetworkCredential().Password
}
Set-Location (Join-Path $PSScriptRoot '..')
$path = Join-Path (Get-Location) '.env.resolution.local'
if ($Initialize -and !(Test-Path -LiteralPath $path)) {
    $staff = [ordered]@{Mira='officer';Inspector='officer';Dev='admin';Asha='admin'}
    foreach ($dept in (Import-Csv Database/data/department_directory.csv).department_id) {
        $staff["Lead $dept"]='department'
        $staff["Crew $dept"]='worker'
    }
    if (!$AllDepartments) {
        $staff=[ordered]@{Mira='officer'; Inspector='officer'; Dev='admin'; 'Lead D002'='department'; 'Crew D002'='worker'}
    }
    $accounts = foreach ($name in $staff.Keys) {
        $key = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
        [pscustomobject]@{
            person=$name; role=$staff[$name]; member=[guid]::NewGuid().ToString()
            encrypted=($key | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString)
        }
    }
    $accounts | ConvertTo-Json | Out-File -LiteralPath $path -NoClobber -Encoding utf8
}
$accounts = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
if ($Initialize) {
    if ($accounts.Count -ne $(if ($AllDepartments) {44} else {5})) {throw "Roster size does not match the chosen scope."}
    $accounts | ForEach-Object {
        $key = Read-NivaranStaffKey $_.encrypted
        $hash = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($key))
        [pscustomobject]@{person=$_.person;role=$_.role;id=$_.member;hash=[Convert]::ToHexString($hash).ToLowerInvariant()}
    } | ConvertTo-Json | python Other_Files/scripts/install_resolution.py
    if ($LASTEXITCODE) { throw 'Installation did not finish. Keep the encrypted file for retry.' }
    return
}
if ($Verify) {
    $httpOptions = @{}
    if ($PSVersionTable.PSVersion.Major -ge 7) {$httpOptions.NoProxy = $true}
    $url='http://localhost:3000/api/v1/resolution'
    foreach ($name in 'Mira','Lead D002','Crew D002','Dev') {
        $a=$accounts | Where-Object person -eq $name
        $auth=@{op='login';member=$a.member;credential=(Read-NivaranStaffKey $a.encrypted)}
        $null=Invoke-RestMethod $url -Method Post -ContentType application/json -Body ($auth | ConvertTo-Json) -SessionVariable session @httpOptions
        try {
            $desk=Invoke-RestMethod $url -Method Post -ContentType application/json -Body '{"op":"list","offset":0,"limit":10,"search":"","filter":"all"}' -WebSession $session @httpOptions
            if ($desk.person -ne $name -or $desk.role -ne $a.role) {throw "Incorrect desk"}
            Write-Output "Verified $name $($desk.role)"
        } finally {
            $null=Invoke-RestMethod $url -Method Post -ContentType application/json -Body '{"op":"logout"}' -WebSession $session @httpOptions
        }
    }
    return
}
if (!$Person) {$accounts | Select-Object person,role;return}
$a=$accounts | Where-Object person -eq $Person.TrimEnd('\')
if (!$a) {throw 'Unknown staff member'}
Write-Output "Membership ID  $($a.member)"
Read-NivaranStaffKey $a.encrypted | Set-Clipboard
Write-Output 'Paste the private key from your clipboard into the staff login. Clear clipboard history after use.'
