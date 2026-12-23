import { Fragment, useState } from "react";
import { type Currency, money } from "../lib/money";
import { Icon } from "../ui/Icon";
import type { Line, Statement } from "./statement";

interface Props {
  statement: Statement;
  home: Currency;
  nameOf: (period: string) => string;
}

const showLatest = (el: HTMLElement | null) => el?.scrollTo({ left: el.scrollWidth });

export function StatementTable({ statement, home, nameOf }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { periods, sections, net } = statement;

  function toggle(key: string) {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  }
  const amounts = ({ amounts, total }: Line) => (
    <>
      {periods.map((period, i) => (
        <td key={period} className="num">
          {amounts[i] ? money(amounts[i], home) : <span className="muted">—</span>}
        </td>
      ))}
      <td className="num report-total report-sum">{money(total, home)}</td>
    </>
  );

  return (
    <div className="card table-card">
      <section
        ref={showLatest}
        className="table-wrap report-wrap"
        aria-label="Amounts by category"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: so that arrow keys can scroll it
        tabIndex={0}
      >
        <table className="table report-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Category</span>
              </th>
              {periods.map((period) => (
                <th key={period} scope="col" className="num">
                  {nameOf(period)}
                </th>
              ))}
              <th scope="col" className="num report-total report-sum">
                Total
              </th>
            </tr>
          </thead>
          {sections.map((section) => (
            <tbody key={section.id}>
              <tr className="report-section">
                <th scope="row">{section.label}</th>
                {amounts(section)}
              </tr>
              {section.parts.map((line) => {
                const key = `${section.id} ${line.id}`;
                const isOpen = open.has(key);
                return (
                  <Fragment key={key}>
                    <tr>
                      <th scope="row">
                        {line.parts.length ? (
                          <button
                            type="button"
                            className="report-fold"
                            aria-expanded={isOpen}
                            onClick={() => toggle(key)}
                          >
                            <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={14} />
                            {line.label}
                          </button>
                        ) : (
                          <span className="report-line">{line.label}</span>
                        )}
                      </th>
                      {amounts(line)}
                    </tr>
                    {isOpen &&
                      line.parts.map((part) => (
                        <tr key={part.id} className="report-part">
                          <th scope="row">{part.label}</th>
                          {amounts(part)}
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          ))}
          <tfoot>
            <tr className="report-section">
              <th scope="row">{net.label}</th>
              {amounts(net)}
            </tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
}
