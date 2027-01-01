import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { formatDecimal } from "../decimal";
import { read, valueOf } from "../testing/host";

const numberOf = (source: string, message: string, defaults?: string[]) => {
  const value = valueOf(source, message, { defaults });
  return value?.type === "number" ? formatDecimal(value.value) : value;
};

const moneyOf = (source: string, message: string, defaults?: string[]) => {
  const value = valueOf(source, message, { defaults });
  return value?.type === "money" ? `${value.minor} ${value.currency}` : value;
};

// Writes digits the way a format does: 1234567.89 as "1,234,567.89".
function written(
  whole: string,
  fraction: string,
  group: string,
  decimal: string,
  indian = false,
): string {
  const groups: string[] = [];
  let rest = whole;
  let size = 3;
  while (rest.length > size) {
    groups.unshift(rest.slice(-size));
    rest = rest.slice(0, -size);
    if (indian) size = 2;
  }
  groups.unshift(rest);
  return groups.join(group) + (fraction ? `${decimal}${fraction}` : "");
}

describe("number (12.3)", () => {
  it("reads the default format", () => {
    expect(numberOf("number", "3,836.10 left")).toBe("3836.10");
    expect(numberOf("number", "70")).toBe("70");
    expect(numberOf("number", "1234567")).toBe("1234567");
    expect(numberOf("number", "0.5")).toBe("0.5");
  });

  it("stops before marks that aren't followed by digits", () => {
    expect(read("number", "70. Next")?.rest).toBe(". Next");
    expect(read("number", "70, 80")?.rest).toBe(", 80");
    expect(read("number", "12abc")?.rest).toBe("abc");
  });

  it("refuses groups of the wrong size", () => {
    expect(read("number", "1,50.00")).toBeNull();
    expect(read("number", "1,2345")).toBeNull();
    expect(read("number", "1234,567")).toBeNull();
  });

  it("reads other formats", () => {
    expect(numberOf('number(format "1.234,56")', "1.234,56")).toBe("1234.56");
    expect(numberOf("number", "1.234,56", ['numbers "1.234,56"'])).toBe(
      "1234.56",
    );
    expect(numberOf('number(format "1 234,56")', "12 345,6")).toBe("12345.6");
    expect(numberOf('number(format "1\'234.56")', "1'234.56")).toBe("1234.56");
    expect(numberOf('number(format "1234,56")', "1234,5")).toBe("1234.5");
    expect(read('number(format "1234,56")', "1.234")?.rest).toBe(".234");
    expect(numberOf('number(format "1,23,456.78")', "1,23,456.78")).toBe(
      "123456.78",
    );
    expect(numberOf('number(format "1,23,456.78")', "12,345")).toBe("12345");
    expect(read('number(format "1,23,456.78")', "123,456")).toBeNull();
    expect(read('number(format "1,23,456.78")', "1,234,567")).toBeNull();
  });

  it("reads signs only when signed", () => {
    expect(numberOf("number(signed)", "-12.5")).toBe("-12.5");
    expect(numberOf("number(signed)", "+12")).toBe("12");
    expect(read("number", "-12")).toBeNull();
    expect(read("number(signed)", "- 12")).toBeNull();
  });

  it("checks integer, min and max", () => {
    expect(numberOf("number(integer)", "12")).toBe("12");
    expect(read("number(integer)", "12.5")).toBeNull();
    expect(numberOf("number(min 1, max 6)", "6")).toBe("6");
    expect(read("number(min 1, max 6)", "6.01")).toBeNull();
    expect(read("number(min 1.5)", "1.4")).toBeNull();
  });

  it("reads back any number written in its format", () => {
    const formats = fc.constantFrom(
      { source: "1,234.56", group: ",", decimal: ".", indian: false },
      { source: "1.234,56", group: ".", decimal: ",", indian: false },
      { source: "1 234,56", group: " ", decimal: ",", indian: false },
      { source: "1234.56", group: "", decimal: ".", indian: false },
      { source: "1,23,456.78", group: ",", decimal: ".", indian: true },
    );
    fc.assert(
      fc.property(
        formats,
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.stringMatching(/^\d{0,4}$/),
        (format, whole, fraction) => {
          const text = written(
            whole.toString(),
            fraction,
            format.group,
            format.decimal,
            format.indian,
          );
          const value = numberOf(
            `number(format "${format.source}")`,
            `${text} end`,
          );
          expect(value).toBe(`${whole}${fraction ? `.${fraction}` : ""}`);
        },
      ),
    );
  });
});

describe("money (12.4)", () => {
  // 20.1: every way the amount is written reads the same.
  it.each([
    "Ksh70.00",
    "Ksh 70.00",
    "KES70.00",
    "kes 70",
    "70.00 KES",
    "70 Ksh.",
  ])("reads %s", (message) => {
    expect(moneyOf("money", message, ['currency "KES"'])).toBe("7000 KES");
  });

  it("takes a code after the number only in capitals", () => {
    const kes = { defaults: ['currency "KES"'] };
    expect(moneyOf("money", "500 USD", ['currency "KES"'])).toBe("50000 USD");
    expect(read("money", "500 usd and more", kes)).toBeNull();
    expect(read("money", "500 Usd", kes)).toBeNull();
    expect(read("money", "500usd", kes)).toBeNull();
    expect(read("money", "500 jpy", kes)).toBeNull();
    expect(read("money(mark none)", "300 eur from Ann", kes)).toBeNull();
    expect(read('money(marks "KES")', "500 usd", kes)).toMatchObject({
      rest: " usd",
    });
    expect(read("money", "300 bob from Ann", kes)).toMatchObject({
      rest: " bob from Ann",
    });
    expect(moneyOf("money", "kes 70", ['currency "USD"'])).toBe("7000 KES");
    expect(moneyOf("money", "70 Ksh.", ['currency "KES"'])).toBe("7000 KES");
    expect(moneyOf("money", "70 ksh", ['currency "USD"'])).toBe("7000 KES");
  });

  it("reads the rows of 20.5", () => {
    expect(moneyOf('money(currency "KES")', "Ksh1,500.5")).toBe("150050 KES");
    expect(read('money(currency "USD")', "$1,50.00")).toBeNull();
    expect(read("money", "$12.50")).toBeNull();
    expect(moneyOf('money(currency "USD")', "$12.50")).toBe("1250 USD");
    expect(moneyOf('money(format "1.234,56")', "1.234,56 €")).toBe(
      "123456 EUR",
    );
    expect(moneyOf('money(format "1,23,456.78")', "₹1,23,456.78")).toBe(
      "12345678 INR",
    );
    expect(moneyOf('money(signed, currency "USD")', "(25.00)")).toBe(
      "-2500 USD",
    );
  });

  it("takes the mark's currency when it names one", () => {
    expect(moneyOf("money", "€5", ['currency "USD"'])).toBe("500 EUR");
    expect(moneyOf("money", "C$5")).toBe("500 CAD");
    expect(moneyOf("money", "US$ 5")).toBe("500 USD");
    expect(moneyOf("money", "$5", ['currency "CAD"'])).toBe("500 CAD");
    expect(read("money", "$5", { defaults: ['currency "EUR"'] })).toBeNull();
  });

  it("needs a currency from a mark, the option or the default", () => {
    expect(read("money", "5.00")).toBeNull();
    expect(moneyOf("money", "5.00", ['currency "GBP"'])).toBe("500 GBP");
    expect(moneyOf('money(currency "GBP")', "5.00", ['currency "USD"'])).toBe(
      "500 GBP",
    );
    expect(read('money(currency "XYZ")', "5.00")).toBeNull();
  });

  it("reads marks with a dot, and not inside words", () => {
    expect(moneyOf("money", "Rs. 500")).toBe("50000 INR");
    expect(moneyOf("money", "Rs.500")).toBe("50000 INR");
    expect(moneyOf("money", "$.50", ['currency "USD"'])).toBe("50 USD");
    expect(moneyOf("money", "$.5", ['currency "USD"'])).toBe("50 USD");
    expect(moneyOf("money", "€.99")).toBe("99 EUR");
    expect(moneyOf("money", "₹.50")).toBe("50 INR");
    expect(moneyOf("money", "₹.500")).toBe("50000 INR");
    expect(moneyOf("money", "$. 50", ['currency "USD"'])).toBe("5000 USD");
    expect(moneyOf("money", "¥.50")).toBe("50 JPY");
    expect(moneyOf('money(format "1.234,56")', "€.500")).toBe("50000 EUR");
    expect(moneyOf('money(format "1.234,56")', "€,50")).toBe("50 EUR");
    expect(
      read("money", "KES.50", { defaults: ['currency "KES"'] }),
    ).toBeNull();
    expect(read("money", "Rsx 500")).toBeNull();
    expect(read("money", "5 KESX")).toBeNull();
    expect(
      read("money", "5 KESX", { defaults: ['currency "KES"'] })?.rest,
    ).toBe(" KESX");
  });

  it("allows only as many decimals as the currency has", () => {
    expect(
      read("money", "$1.505", { defaults: ['currency "USD"'] }),
    ).toBeNull();
    expect(moneyOf("money", "¥1,500")).toBe("1500 JPY");
    expect(read("money", "¥1,500.5")).toBeNull();
  });

  it("checks mark required, mark none and marks", () => {
    expect(
      read("money(mark required)", "1,250.00", {
        defaults: ['currency "USD"'],
      }),
    ).toBeNull();
    expect(
      moneyOf("money(mark required)", "$1,250.00", ['currency "USD"']),
    ).toBe("125000 USD");
    expect(read('money(mark none, currency "USD")', "$5")).toBeNull();
    expect(read('money(mark none, currency "USD")', "5 USD")).toBeNull();
    expect(moneyOf('money(mark none, currency "USD")', "5")).toBe("500 USD");
    expect(moneyOf('money(marks "Ksh")', "Ksh5")).toBe("500 KES");
    expect(read('money(marks "Ksh")', "KES5")).toBeNull();
  });

  it("reads signs and negative words", () => {
    const usd = ['currency "USD"'];
    expect(moneyOf("money(signed)", "-$5", usd)).toBe("-500 USD");
    expect(moneyOf("money(signed)", "$-5", usd)).toBe("-500 USD");
    expect(moneyOf("money(signed)", "($5.00)", usd)).toBe("-500 USD");
    expect(read("money(signed)", "($5.00", { defaults: usd })).toBeNull();
    expect(read("money", "-5", { defaults: usd })).toBeNull();
    expect(moneyOf('money(negative "DR" "CR")', "5.00 DR", usd)).toBe(
      "-500 USD",
    );
    expect(moneyOf('money(negative "DR")', "5.00DR", usd)).toBe("-500 USD");
    expect(
      read('money(negative "DR")', "5.00 DRY", { defaults: usd })?.rest,
    ).toBe(" DRY");
  });

  it("refuses amounts too big to hold", () => {
    expect(
      read("money", "$99999999999999999999", { defaults: ['currency "USD"'] }),
    ).toBeNull();
  });

  it("reads back any amount, with the mark before or after", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.constantFrom("€", "EUR", "eur"),
        fc.boolean(),
        fc.boolean(),
        (minor, mark, before, space) => {
          const digits = minor.toString().padStart(3, "0");
          const amount = written(
            digits.slice(0, -2),
            digits.slice(-2),
            ",",
            ".",
          );
          const gap = space ? " " : "";
          const message = before
            ? `${mark}${gap}${amount}`
            : `${amount}${gap}${mark.toUpperCase()}`;
          expect(moneyOf("money", `${message} next`)).toBe(`${minor} EUR`);
        },
      ),
    );
  });
});
