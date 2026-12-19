# Crée le raccourci « Fabric » sur le Bureau (équivaut à `npm start`, console réduite). L'icône est hub/icon.ico,
# découpée dans l'image de référence puis mise à toutes les tailles par `npx tauri icon`.
$root = Split-Path $PSScriptRoot
# Windows garde les icônes en cache par chemin : le raccourci en reçoit une copie nommée d'après son contenu.
$source = Join-Path $root 'hub\icon.ico'
$dir = Join-Path $root 'data'
$null = New-Item -ItemType Directory -Force $dir
$ico = Join-Path $dir ".icone-$((Get-FileHash $source).Hash.Substring(0, 8)).ico"
Copy-Item $source $ico -Force

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Fabric.lnk'))
$link.TargetPath = $env:ComSpec
$link.Arguments = '/c npm start'
$link.WorkingDirectory = $root
$link.IconLocation = "$ico,0"
$link.WindowStyle = 7
$link.Description = 'Fabric'
$link.Save()
Write-Output $link.FullName
