param(
  [string]$Source = "public/assets/images/assemblylab-logo-source.jpg",
  [string]$LogoOutput = "public/assets/images/assemblylab-logo.png",
  [string]$FaviconOutput = "public/favicon.ico"
)

Add-Type -AssemblyName System.Drawing

$processorSource = @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;

public static class AssemblyLabLogoProcessor
{
    private static double Luminance(Color color)
    {
        return (0.2126 * color.R) + (0.7152 * color.G) + (0.0722 * color.B);
    }

    public static int[] Process(string sourcePath, string outputPath)
    {
        using (var source = new Bitmap(sourcePath))
        {
            int width = source.Width;
            int height = source.Height;
            int pixelCount = width * height;
            var bright = new bool[pixelCount];

            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    Color color = source.GetPixel(x, y);
                    double luminance = Luminance(color);
                    bright[(y * width) + x] = luminance >= 96;
                }
            }

            // Every checkerboard tile is dim and small. Retaining all larger
            // bright components captures the separately outlined brain,
            // center diamond, stem, and terminal nodes as one final mark.
            var connected = new bool[pixelCount];
            var visited = new bool[pixelCount];
            for (int start = 0; start < pixelCount; start++)
            {
                if (!bright[start] || visited[start]) continue;
                var component = new List<int>();
                var queue = new Queue<int>();
                queue.Enqueue(start);
                visited[start] = true;

                while (queue.Count > 0)
                {
                    int index = queue.Dequeue();
                    component.Add(index);
                    int x = index % width;
                    int y = index / width;
                    int[] neighbors = { index - 1, index + 1, index - width, index + width };

                    foreach (int neighbor in neighbors)
                    {
                        if (neighbor < 0 || neighbor >= pixelCount || visited[neighbor] || !bright[neighbor]) continue;
                        int neighborX = neighbor % width;
                        int neighborY = neighbor / width;
                        if (Math.Abs(neighborX - x) + Math.Abs(neighborY - y) != 1) continue;
                        visited[neighbor] = true;
                        queue.Enqueue(neighbor);
                    }
                }

                if (component.Count >= 80)
                {
                    foreach (int index in component) connected[index] = true;
                }
            }

            var outside = new bool[pixelCount];
            var outsideQueue = new Queue<int>();
            Action<int> addOutside = delegate(int index)
            {
                if (!connected[index] && !outside[index])
                {
                    outside[index] = true;
                    outsideQueue.Enqueue(index);
                }
            };

            for (int x = 0; x < width; x++)
            {
                addOutside(x);
                addOutside(((height - 1) * width) + x);
            }
            for (int y = 0; y < height; y++)
            {
                addOutside(y * width);
                addOutside((y * width) + width - 1);
            }

            while (outsideQueue.Count > 0)
            {
                int index = outsideQueue.Dequeue();
                int x = index % width;
                int y = index / width;
                int[] neighbors = { index - 1, index + 1, index - width, index + width };

                foreach (int neighbor in neighbors)
                {
                    if (neighbor < 0 || neighbor >= pixelCount || outside[neighbor] || connected[neighbor]) continue;
                    int neighborX = neighbor % width;
                    int neighborY = neighbor / width;
                    if (Math.Abs(neighborX - x) + Math.Abs(neighborY - y) != 1) continue;
                    outside[neighbor] = true;
                    outsideQueue.Enqueue(neighbor);
                }
            }

            var solid = new bool[pixelCount];
            var dilated = new bool[pixelCount];
            for (int index = 0; index < pixelCount; index++) solid[index] = !outside[index];

            const int radius = 5;
            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    if (!solid[(y * width) + x]) continue;
                    for (int dy = -radius; dy <= radius; dy++)
                    {
                        int neighborY = y + dy;
                        if (neighborY < 0 || neighborY >= height) continue;
                        int extent = (int)Math.Floor(Math.Sqrt((radius * radius) - (dy * dy)));
                        for (int dx = -extent; dx <= extent; dx++)
                        {
                            int neighborX = x + dx;
                            if (neighborX >= 0 && neighborX < width)
                                dilated[(neighborY * width) + neighborX] = true;
                        }
                    }
                }
            }

            int minX = width;
            int minY = height;
            int maxX = 0;
            int maxY = 0;
            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    if (!dilated[(y * width) + x]) continue;
                    minX = Math.Min(minX, x);
                    minY = Math.Min(minY, y);
                    maxX = Math.Max(maxX, x);
                    maxY = Math.Max(maxY, y);
                }
            }

            const int padding = 8;
            minX = Math.Max(0, minX - padding);
            minY = Math.Max(0, minY - padding);
            maxX = Math.Min(width - 1, maxX + padding);
            maxY = Math.Min(height - 1, maxY + padding);
            int cropWidth = maxX - minX + 1;
            int cropHeight = maxY - minY + 1;

            using (var logo = new Bitmap(cropWidth, cropHeight, PixelFormat.Format32bppArgb))
            {
                for (int y = minY; y <= maxY; y++)
                {
                    for (int x = minX; x <= maxX; x++)
                    {
                        int index = (y * width) + x;
                        Color output = Color.Transparent;
                        if (solid[index])
                        {
                            Color sourceColor = source.GetPixel(x, y);
                            output = Color.FromArgb(255, sourceColor.R, sourceColor.G, sourceColor.B);
                        }
                        else if (dilated[index])
                        {
                            output = Color.FromArgb(255, 15, 15, 15);
                        }
                        logo.SetPixel(x - minX, y - minY, output);
                    }
                }
                logo.Save(outputPath, ImageFormat.Png);
            }

            return new[] { cropWidth, cropHeight, minX, minY };
        }
    }
}
'@

Add-Type -TypeDefinition $processorSource -ReferencedAssemblies System.Drawing

function Resize-ContainedBitmap(
  [System.Drawing.Bitmap]$SourceBitmap,
  [int]$Size,
  [int]$Padding
) {
  $canvas = [System.Drawing.Bitmap]::new($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $graphics = [System.Drawing.Graphics]::FromImage($canvas)
  $graphics.Clear([System.Drawing.Color]::Transparent)
  $graphics.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceOver
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality

  $available = $Size - (2 * $Padding)
  $scale = [Math]::Min($available / $SourceBitmap.Width, $available / $SourceBitmap.Height)
  $width = [Math]::Max(1, [int][Math]::Round($SourceBitmap.Width * $scale))
  $height = [Math]::Max(1, [int][Math]::Round($SourceBitmap.Height * $scale))
  $x = [int](($Size - $width) / 2)
  $y = [int](($Size - $height) / 2)
  $graphics.DrawImage($SourceBitmap, $x, $y, $width, $height)
  $graphics.Dispose()

  return $canvas
}

function Write-MultiSizeIcon(
  [System.Drawing.Bitmap]$SourceBitmap,
  [string]$Path,
  [int[]]$Sizes
) {
  $pngPayloads = [System.Collections.Generic.List[byte[]]]::new()

  foreach ($size in $Sizes) {
    $padding = [Math]::Max(1, [int][Math]::Round($size * 0.05))
    $resized = Resize-ContainedBitmap $SourceBitmap $size $padding
    $memory = [System.IO.MemoryStream]::new()
    $resized.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngPayloads.Add($memory.ToArray())
    $memory.Dispose()
    $resized.Dispose()
  }

  $stream = [System.IO.File]::Open($Path, [System.IO.FileMode]::Create)
  $writer = [System.IO.BinaryWriter]::new($stream)
  $writer.Write([uint16]0)
  $writer.Write([uint16]1)
  $writer.Write([uint16]$Sizes.Count)

  $offset = 6 + (16 * $Sizes.Count)
  for ($i = 0; $i -lt $Sizes.Count; $i++) {
    $size = $Sizes[$i]
    $writer.Write([byte]($(if ($size -ge 256) { 0 } else { $size })))
    $writer.Write([byte]($(if ($size -ge 256) { 0 } else { $size })))
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$pngPayloads[$i].Length)
    $writer.Write([uint32]$offset)
    $offset += $pngPayloads[$i].Length
  }

  foreach ($payload in $pngPayloads) {
    $writer.Write($payload)
  }

  $writer.Dispose()
  $stream.Dispose()
}

$sourcePath = (Resolve-Path $Source).Path
$logoPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $LogoOutput))
$faviconPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $FaviconOutput))
$rootFaviconPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) "favicon.ico"))

$result = [AssemblyLabLogoProcessor]::Process($sourcePath, $logoPath)
$cropWidth = $result[0]
$cropHeight = $result[1]
$minX = $result[2]
$minY = $result[3]
$logoBitmap = [System.Drawing.Bitmap]::FromFile($logoPath)

# The central diamond remains recognizable at browser-tab size.
$diamondRect = [System.Drawing.Rectangle]::new(430 - $minX, 153 - $minY, 202, 184)
$faviconSource = $logoBitmap.Clone($diamondRect, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
Write-MultiSizeIcon $faviconSource $faviconPath @(16, 32, 48, 64, 128, 256)
Copy-Item $faviconPath $rootFaviconPath -Force

$faviconSource.Dispose()
$logoBitmap.Dispose()

Write-Output "Created $LogoOutput ($cropWidth x $cropHeight, transparent PNG)"
Write-Output "Created $FaviconOutput and favicon.ico (16-256 px multi-size ICO)"