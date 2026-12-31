package typedcode

import (
	"errors"
	"testing"
)

func TestBothSidesHaveToHaveTheCodeAndTheConnection(t *testing.T) {
	exchange := Exchange{Starter: "one", Answerer: "other", Purpose: "testing\n"}
	code, here := New(), []byte("this connection")
	if !IsCode(code) || IsCode(code[1:]) || IsCode("ABC10O") {
		t.Errorf("%q isn't a code, or something else is", code)
	}
	elsewhere := exchange
	elsewhere.Purpose = "something else\n"
	for name, test := range map[string]struct {
		exchange Exchange
		code     string
		binding  []byte
		isRight  bool
	}{
		"the same":           {exchange, code, here, true},
		"another code":       {exchange, "222222", here, false},
		"another connection": {exchange, code, []byte("another"), false},
		"another purpose":    {elsewhere, code, here, false},
	} {
		started, err := exchange.Start(code, here)
		if err != nil {
			t.Fatal(err)
		}
		answered, err := test.exchange.Answer(test.code, test.binding, started.CPace)
		if err != nil {
			t.Fatal(err)
		}
		confirmation, err := started.Finish(answered.CPace, answered.Confirmation)
		if (err == nil) != test.isRight || !test.isRight && !errors.Is(err, ErrWrong) {
			t.Errorf("%s: the one that started got %v", name, err)
		}
		if err := answered.Check(confirmation); (err == nil) != test.isRight {
			t.Errorf("%s: the other one got %v", name, err)
		}
	}
	if _, err := exchange.Answer(code, here, nil); !errors.Is(err, ErrWrong) {
		t.Errorf("got %v for no message", err)
	}
}
