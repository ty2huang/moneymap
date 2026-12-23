import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Chart } from "./Chart";
import { scaleFor } from "./scale";

test.each([
  ["of cents", [900], true, ["$0.00", "$2.50", "$5.00", "$7.50", "$10.00"]],
  ["of dollars", [90_000], true, ["$0", "$250", "$500", "$750", "$1,000"]],
  [
    "close together above a million",
    [123_450_000, 123_680_000],
    false,
    ["$1.234M", "$1.235M", "$1.236M", "$1.237M"],
  ],
])("says amounts %s in full", (_, values, fromZero, want) => {
  const { container } = render(
    <Chart
      label="Net worth"
      scale={scaleFor(values, { fromZero })}
      home="CAD"
      count={1}
      placeOf={() => 0.5}
      labelOf={() => ""}
      readoutOf={() => ({ title: "", rows: [] })}
    >
      {() => null}
    </Chart>,
  );
  const ticks = [...container.querySelectorAll(".chart-ticks span")].map((x) => x.textContent);
  expect(ticks).toEqual(want);
});
