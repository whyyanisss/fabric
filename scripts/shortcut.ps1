# Crée le raccourci « Fabric » sur le Bureau (équivaut à `npm start`, sans fenêtre de terminal ;
# pour voir les messages ou les erreurs, lancer `npm start` à la main). L'icône est hub/icon.ico,
# découpée dans l'image de référence puis mise à toutes les tailles par `npx tauri icon`.
$root = Split-Path $PSScriptRoot
# Windows garde les icônes en cache par chemin : le raccourci en reçoit une copie nommée d'après son contenu.
$source = Join-Path $root 'hub\icon.ico'
$dir = Join-Path $root 'data'
$null = New-Item -ItemType Directory -Force $dir
$ico = Join-Path $dir ".icone-$((Get-FileHash $source).Hash.Substring(0, 8)).ico"
Copy-Item $source $ico -Force

$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Fabric.lnk'))
# conhost sans écran : ni console, ni onglet du Terminal Windows.
$link.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
$link.Arguments = '--headless cmd /c npm start'
$link.WorkingDirectory = $root
$link.IconLocation = "$ico,0"
$link.Description = 'Fabric'
$link.Save()
Write-Output $link.FullName
