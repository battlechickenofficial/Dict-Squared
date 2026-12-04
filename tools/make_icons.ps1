# Draws the app / tray icons (辞² on a gradient tile) with System.Drawing.
Add-Type -AssemblyName System.Drawing
$out = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) "assets"
function Draw($size, $path) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $r = [int]($size * 0.22)
  $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2; $s = $size - 1
  $gp.AddArc(0, 0, $d, $d, 180, 90); $gp.AddArc($s - $d, 0, $d, $d, 270, 90); $gp.AddArc($s - $d, $s - $d, $d, $d, 0, 90); $gp.AddArc(0, $s - $d, $d, $d, 90, 90); $gp.CloseFigure()
  $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.Point 0,0), (New-Object System.Drawing.Point $size,$size), ([System.Drawing.Color]::FromArgb(255,122,162,255)), ([System.Drawing.Color]::FromArgb(255,193,140,255))
  $g.FillPath($br, $gp)
  $font = New-Object System.Drawing.Font "Yu Gothic UI", ([float]($size * 0.56)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
  $txt = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255,18,20,28))
  $rect = New-Object System.Drawing.RectangleF ([float](-$size*0.05)), ([float]($size*0.03)), ([float]$size), ([float]$size)
  $g.DrawString([string][char]0x8F9E, $font, $txt, $rect, $sf)
  $f2 = New-Object System.Drawing.Font "Segoe UI", ([float]($size * 0.26)), ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString("2", $f2, $txt, ([float]($size*0.70)), ([float]($size*0.06)))
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
Draw 256 (Join-Path $out "icon.png")
Draw 32 (Join-Path $out "tray.png")
# .ico with an embedded 256px PNG
$png = [IO.File]::ReadAllBytes((Join-Path $out "icon.png"))
$ms = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $ms
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]1)
$w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([byte]0); $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$png.Length); $w.Write([UInt32]22)
$w.Write($png); $w.Flush()
[IO.File]::WriteAllBytes((Join-Path $out "icon.ico"), $ms.ToArray())
