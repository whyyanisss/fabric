# Crée le raccourci « Fabric » sur le Bureau (équivaut à `npm start`, console réduite). L'icône vient de hub/icon.svg,
# qui n'est fait que de rectangles.
$root = Split-Path $PSScriptRoot
$ico = Join-Path $root 'hub\icon.ico'

Add-Type -AssemblyName System.Drawing
[xml]$svg = Get-Content -Raw (Join-Path $root 'hub\icon.svg')
$x0, $y0, $w, $null = $svg.svg.viewBox -split ' ' | ForEach-Object { [int]$_ }
$scale = 256 / $w
$bmp = New-Object Drawing.Bitmap 256, 256
$g = [Drawing.Graphics]::FromImage($bmp)
foreach ($r in $svg.SelectNodes("//*[local-name()='rect']")) {
  $brush = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($r.fill))
  $g.FillRectangle($brush, [int](([int]$r.x - $x0) * $scale), [int](([int]$r.y - $y0) * $scale), [int]([int]$r.width * $scale), [int]([int]$r.height * $scale))
  $brush.Dispose()
}
$g.Dispose()
$png = New-Object IO.MemoryStream
$bmp.Save($png, [Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

# Fichier .ico à une seule image : en-tête, une entrée (256 px s'écrit 0), puis le PNG.
$out = New-Object IO.MemoryStream
$b = New-Object IO.BinaryWriter $out
$b.Write([uint16]0); $b.Write([uint16]1); $b.Write([uint16]1)
$b.Write([byte[]](0, 0, 0, 0)); $b.Write([uint16]1); $b.Write([uint16]32)
$b.Write([uint32]$png.Length); $b.Write([uint32]22)
$b.Write($png.ToArray())
[IO.File]::WriteAllBytes($ico, $out.ToArray())

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Fabric.lnk'))
$link.TargetPath = $env:ComSpec
$link.Arguments = '/c npm start'
$link.WorkingDirectory = $root
$link.IconLocation = "$ico,0"
$link.WindowStyle = 7
$link.Description = 'Fabric'
$link.Save()
Write-Output $link.FullName
