param([Parameter(Mandatory)][string]$PublicCertificate)
$ErrorActionPreference = 'Stop'
# PowerShell 7+. The only file exported is a public certificate for the test APK.
$key = [Security.Cryptography.RSA]::Create(2048)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=ReVive USB rehearsal', $key, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress([Net.IPAddress]::Loopback)
    $request.CertificateExtensions.Add($names.Build())
    $now = [DateTimeOffset]::UtcNow
    $cert = $request.CreateSelfSigned($now.AddMinutes(-5), $now.AddDays(7))
    [IO.File]::WriteAllText($PublicCertificate, $cert.ExportCertificatePem())
    $env:REVIVE_USB_CERT = $PublicCertificate
    $env:REVIVE_USB_EPHEMERAL_PEM = $key.ExportPkcs8PrivateKeyPem()
    & node (Join-Path $PSScriptRoot 'relay.mjs')
    exit $LASTEXITCODE
} finally {
    Remove-Item Env:REVIVE_USB_EPHEMERAL_PEM -ErrorAction SilentlyContinue
    $key.Dispose()
}
