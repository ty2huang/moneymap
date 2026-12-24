package tray

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
)

var (
	red  = color.NRGBA{0xD9, 0x36, 0x2B, 0xFF}
	dark = color.NRGBA{0x3A, 0x3F, 0x45, 0xFF}
)

// How much of its colour the icon keeps while the server is stopped.
const faded = 0.5

// An .ico file has a header, an entry for each image, and then the images:
// https://learn.microsoft.com/previous-versions/ms997538(v=msdn.10)
const headerSize, entrySize = 6, 16

// Marked draws a mark on every size in an .ico file, whose images have to be PNGs.
func Marked(ico []byte, mark Mark) ([]byte, error) {
	if mark == NoMark {
		return ico, nil
	}
	if len(ico) < headerSize {
		return nil, fmt.Errorf("an icon of %d bytes", len(ico))
	}
	count := int(binary.LittleEndian.Uint16(ico[4:]))
	start := headerSize + count*entrySize
	if len(ico) < start {
		return nil, fmt.Errorf("an icon with %d images in %d bytes", count, len(ico))
	}
	header, images := bytes.Clone(ico[:start]), []byte{}
	for i := range count {
		entry := header[headerSize+i*entrySize:][:entrySize]
		size, offset := uint64(binary.LittleEndian.Uint32(entry[8:])), uint64(binary.LittleEndian.Uint32(entry[12:]))
		if offset+size > uint64(len(ico)) {
			return nil, fmt.Errorf("image %d isn't in the icon", i)
		}
		original, err := png.Decode(bytes.NewReader(ico[offset : offset+size]))
		if err != nil {
			return nil, fmt.Errorf("image %d of the icon: %w", i, err)
		}
		var marked bytes.Buffer
		if err := png.Encode(&marked, drawMark(original, mark)); err != nil {
			return nil, err
		}
		binary.LittleEndian.PutUint32(entry[8:], uint32(marked.Len()))
		binary.LittleEndian.PutUint32(entry[12:], uint32(start+len(images)))
		images = append(images, marked.Bytes()...)
	}
	return append(header, images...), nil
}

func drawMark(original image.Image, mark Mark) image.Image {
	bounds := original.Bounds()
	marked := image.NewNRGBA(bounds)
	draw.Draw(marked, bounds, original, bounds.Min, draw.Src)
	size := float64(bounds.Dx())
	// The mark is in the bottom right corner, with a gap around it.
	radius := size * 0.29
	centre := size - radius
	fill := red
	if mark == IsStopped {
		fill = dark
		for i := 3; i < len(marked.Pix); i += 4 {
			marked.Pix[i] = uint8(float64(marked.Pix[i]) * faded)
		}
	}
	isIn := func(radius float64) func(x, y float64) bool {
		return func(x, y float64) bool { return (x-centre)*(x-centre)+(y-centre)*(y-centre) <= radius*radius }
	}
	paint(marked, color.NRGBA{}, isIn(radius+size*0.06))
	paint(marked, fill, isIn(radius))
	if mark == IsStopped {
		half := radius * 0.4
		paint(marked, color.NRGBA{0xFF, 0xFF, 0xFF, 0xFF}, func(x, y float64) bool {
			return max(x-centre, centre-x) <= half && max(y-centre, centre-y) <= half
		})
	}
	return marked
}

// paint gives a shape a colour, with smooth edges.
func paint(on *image.NRGBA, with color.NRGBA, isIn func(x, y float64) bool) {
	const samples = 4
	bounds := on.Bounds()
	for y := range bounds.Dy() {
		for x := range bounds.Dx() {
			covered := 0
			for i := range samples * samples {
				if isIn(float64(x)+(float64(i%samples)+0.5)/samples, float64(y)+(float64(i/samples)+0.5)/samples) {
					covered++
				}
			}
			if covered > 0 {
				at := image.Pt(bounds.Min.X+x, bounds.Min.Y+y)
				on.SetNRGBA(at.X, at.Y, mix(on.NRGBAAt(at.X, at.Y), with, float64(covered)/(samples*samples)))
			}
		}
	}
}

// mix weighs the colours by how opaque they are, so that a see-through one doesn't darken the other.
func mix(a, b color.NRGBA, share float64) color.NRGBA {
	ofA, ofB := float64(a.A)*(1-share), float64(b.A)*share
	alpha := ofA + ofB
	if alpha == 0 {
		return color.NRGBA{}
	}
	channel := func(a, b uint8) uint8 { return uint8((float64(a)*ofA+float64(b)*ofB)/alpha + 0.5) }
	return color.NRGBA{channel(a.R, b.R), channel(a.G, b.G), channel(a.B, b.B), uint8(alpha + 0.5)}
}
