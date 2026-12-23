package store

import "math/bits"

const e8 = 100_000_000

// scaled is n × by ÷ over, rounded to the nearest whole number, with halves away from zero. by must not be negative, and
// over must be positive. A result that doesn't fit is the largest that does.
func scaled(n, by, over int64) int64 {
	size := uint64(n)
	if n < 0 {
		size = -size
	}
	high, low := bits.Mul64(size, uint64(by))
	low, carry := bits.Add64(low, uint64(over)/2, 0)
	high += carry
	const most = 1<<63 - 1
	result := uint64(most)
	if high < uint64(over) {
		quotient, _ := bits.Div64(high, low, uint64(over))
		result = min(quotient, most)
	}
	if n < 0 {
		return -int64(result)
	}
	return int64(result)
}

// worth is in cents.
func worth(sharesE8, priceE8 int64) int64 { return scaled(sharesE8, priceE8, e8*e8/100) }
