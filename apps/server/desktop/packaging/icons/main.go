// Command icons draws the .ico files in the packaging folder: go run ./packaging/icons
package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"log"
	"math"
	"os"
)

// Windows shows small icons at 16 pixels and large ones at 32, times the screen's scaling. A size that's missing gets
// blurry, because Windows scales another one. These cover 100% to 200%, and 256 is for large tiles.
var sizes = []int{16, 20, 24, 28, 32, 40, 48, 56, 64, 128, 256}

type point struct{ x, y float64 }

// The map, on the 32 by 32 grid of icon.svg.
var (
	folds  = []float64{7.5, 13, 19, 24.5}
	top    = []float64{10.5, 8.5, 10.5, 8.5}
	bottom = []float64{23.5, 21.5, 23.5, 21.5}
)

const grid, corner, stroke = 32.0, 8.0, 2.0

func main() {
	for path, background := range map[string]color.NRGBA{
		"packaging/icon.ico":         {0x0F, 0x6B, 0x62, 0xFF},
		"packaging/staging/icon.ico": {0x6A, 0x3F, 0xA0, 0xFF},
	} {
		ico, err := encode(background)
		if err != nil {
			log.Fatal(err)
		}
		if err := os.WriteFile(path, ico, 0o600); err != nil {
			log.Fatal(err)
		}
	}
}

// https://learn.microsoft.com/previous-versions/ms997538(v=msdn.10)
func encode(background color.NRGBA) ([]byte, error) {
	const headerSize, entrySize = 6, 16
	header := binary.LittleEndian.AppendUint16([]byte{0, 0, 1, 0}, uint16(len(sizes)))
	var images []byte
	for _, size := range sizes {
		var file bytes.Buffer
		if err := png.Encode(&file, draw(size, background)); err != nil {
			return nil, err
		}
		// 256 is written as 0.
		header = append(header, byte(size), byte(size), 0, 0)
		header = binary.LittleEndian.AppendUint16(header, 1)
		header = binary.LittleEndian.AppendUint16(header, 32)
		header = binary.LittleEndian.AppendUint32(header, uint32(file.Len()))
		header = binary.LittleEndian.AppendUint32(header, uint32(headerSize+len(sizes)*entrySize+len(images)))
		images = append(images, file.Bytes()...)
	}
	return append(header, images...), nil
}

func draw(size int, background color.NRGBA) image.Image {
	scale := float64(size) / grid
	// The upright lines cover whole pixels, so that they're sharp at small sizes too.
	width := math.Max(1, math.RoundToEven(stroke*scale))
	fit := func(at float64) float64 { return math.Round(at*scale-width/2) + width/2 }
	upper, lower := make([]point, len(folds)), make([]point, len(folds))
	for i, x := range folds {
		// Mirrored, so that rounding keeps the map in the middle.
		if x > grid/2 {
			x = float64(size) - fit(grid-x)
		} else {
			x = fit(x)
		}
		upper[i], lower[i] = point{x, top[i] * scale}, point{x, bottom[i] * scale}
	}
	isLine := func(p point) bool {
		for i := range folds {
			if distance(p, upper[i], lower[i]) <= width/2 ||
				i > 0 && (distance(p, upper[i-1], upper[i]) <= width/2 || distance(p, lower[i-1], lower[i]) <= width/2) {
				return true
			}
		}
		return false
	}
	radius := corner * scale
	isInside := func(p point) bool {
		inner := point{min(max(p.x, radius), float64(size)-radius), min(max(p.y, radius), float64(size)-radius)}
		return math.Hypot(p.x-inner.x, p.y-inner.y) <= radius
	}

	const samples = 8
	icon := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			inside, line := 0, 0
			for i := range samples * samples {
				p := point{float64(x) + (float64(i%samples)+0.5)/samples, float64(y) + (float64(i/samples)+0.5)/samples}
				if isInside(p) {
					inside++
				}
				if isLine(p) {
					line++
				}
			}
			// The lines are never at the edge, where the background is see-through.
			mix := func(from uint8) uint8 {
				return uint8(math.Round(float64(from) + (0xFF-float64(from))*float64(line)/(samples*samples)))
			}
			icon.SetNRGBA(x, y, color.NRGBA{
				mix(background.R), mix(background.G), mix(background.B),
				uint8(math.Round(0xFF * float64(inside) / (samples * samples))),
			})
		}
	}
	return icon
}

func distance(p, from, to point) float64 {
	dx, dy := to.x-from.x, to.y-from.y
	along := min(max(((p.x-from.x)*dx+(p.y-from.y)*dy)/(dx*dx+dy*dy), 0), 1)
	return math.Hypot(p.x-from.x-along*dx, p.y-from.y-along*dy)
}
