const DOCS = "https://aurelwallet.com/docs";

export type Help = {
  // How it's written, shown as code.
  usage: string;
  text: string;
  docs: string;
};

export type Option = { usage: string; text: string };

export const KEYWORDS: Record<string, Help> = {
  language: {
    usage: "language 2",
    text: "The first line of every file: the version of HellText it's written in. Use 2, the latest.",
    docs: `${DOCS}/files#layout`,
  },
  defaults: {
    usage: 'defaults\n  currency "USD"',
    text: "What matchers and functions assume when a step doesn't say otherwise. Every default is optional.",
    docs: `${DOCS}/files#defaults`,
  },
  define: {
    usage: "define name\n  steps…",
    text: "Names some steps. `use name` runs them in a recipe, as if they were written there.",
    docs: `${DOCS}/steps#use`,
  },
  recipe: {
    usage: "recipe name\n  when …\n  steps…\n  output\n    field = value",
    text: "One way to read a kind of message. Recipes are tried in order, and the first that can read the message wins.",
    docs: `${DOCS}/files#layout`,
  },
  when: {
    usage: 'when contains "card ending" and not starts with "Payment"',
    text: "Says which messages the recipe is for, looking at the whole message. If any `when` line isn't true, the recipe is skipped.",
    docs: `${DOCS}/steps#when`,
  },
  status: {
    usage: "status coming",
    text: "A recipe with `status coming` has `when` lines and no steps. It recognizes a kind of message the file can't read yet, so the message is reported as not supported yet, instead of unreadable.",
    docs: `${DOCS}/steps#status`,
  },
  output: {
    usage: 'output\n  type = "debit"\n  amount = amount',
    text: "The fields the recipe gives back, each worked out from an expression.",
    docs: `${DOCS}/output`,
  },
  stacks: {
    usage: "stacks on plugin ability\n  base.amount = amount",
    text: "Joins this reading to an earlier message, read by another plugin's ability. Each line compares one of the earlier reading's fields with a value from this recipe.",
    docs: `${DOCS}/output`,
  },
  or: {
    usage: "either\n  steps…\nor\n  steps…",
    text: "Starts the next branch of an `either` block.",
    docs: `${DOCS}/steps#either`,
  },
  end: {
    usage: "expect end",
    text: "Matches only at the end of the message, give or take some punctuation. `text until end` reads to the end.",
    docs: `${DOCS}/matchers#end`,
  },
  text: {
    usage: 'capture person = text until "on" | "at"',
    text: "Keeps everything up to the first place where something matches, and leaves that for the next step.",
    docs: `${DOCS}/steps#capture`,
  },
};

export const STEPS: Record<string, Help> = {
  expect: {
    usage: 'expect "you paid" | "you spent"',
    text: "Checks that something comes next, at the cursor, and moves past it. List choices with `|`.",
    docs: `${DOCS}/steps#expect`,
  },
  find: {
    usage: 'find "ref" within 2 words',
    text: "Looks for the first place from the cursor on where something matches, and moves past it. With `within N words`, it only looks at the next few words.",
    docs: `${DOCS}/steps#find`,
  },
  capture: {
    usage: "capture amount = money",
    text: "Reads something at the cursor and keeps it under a name. `capture /pattern/` keeps each named group under its own name.",
    docs: `${DOCS}/steps#capture`,
  },
  skip: {
    usage: "skip 2 words",
    text: "Like `expect`, for parts you don't need. `skip N words` moves past a number of words, whatever they are.",
    docs: `${DOCS}/steps#skip`,
  },
  optional: {
    usage: 'optional\n  expect "fee"\n  capture fee = money',
    text: "Tries the steps inside. If one fails, the cursor and every value go back to how they were, and the recipe carries on. Never fails.",
    docs: `${DOCS}/steps#optional`,
  },
  either: {
    usage: 'either\n  expect "received"\nor\n  expect "sent"',
    text: "Tries its branches in order and keeps the first that succeeds. Each branch starts from the same place.",
    docs: `${DOCS}/steps#either`,
  },
  check: {
    usage: "check words(person) 1..4",
    text: "Fails unless an expression is true. Use it to refuse a reading that can't be right.",
    docs: `${DOCS}/steps#check`,
  },
  let: {
    usage: "let doubled = amount * 2",
    text: "Works out a value and keeps it under a name. Never moves the cursor and never fails. If the value can't be worked out, it's empty.",
    docs: `${DOCS}/steps#let`,
  },
  use: {
    usage: "use name",
    text: "Runs the steps of a `define` block here, as if they were written in the recipe.",
    docs: `${DOCS}/steps#use`,
  },
};

export const MATCHERS: Record<
  string,
  Help & { options: Record<string, Option> }
> = {
  code: {
    usage: "code(length 10, caps)",
    text: "A run of letters and digits, like a reference. Without options, 1 to 40 characters.",
    docs: `${DOCS}/matchers#code`,
    options: {
      length: {
        usage: "length 10",
        text: "That many characters, or a range like `length 8..12`.",
      },
      caps: { usage: "caps", text: "Every letter is a capital." },
      letters: { usage: "letters", text: "Only letters." },
      digits: { usage: "digits", text: "Only digits." },
      mixed: { usage: "mixed", text: "At least one letter and one digit." },
      ascii: { usage: "ascii", text: "Only the letters A to Z and digits." },
    },
  },
  number: {
    usage: "number(integer)",
    text: "A number, written in the file's number format.",
    docs: `${DOCS}/matchers#number`,
    options: {
      format: {
        usage: 'format "1.234,56"',
        text: "A number format other than the default.",
      },
      integer: { usage: "integer", text: "No decimals." },
      signed: { usage: "signed", text: "A `-` or `+` in front is allowed." },
      min: { usage: "min 1", text: "The number must be at least this." },
      max: { usage: "max 100", text: "The number must be at most this." },
    },
  },
  money: {
    usage: 'money(marks "$" "USD")',
    text: "A number with an optional currency mark just before or after it, like `USD`, `$` or `€`.",
    docs: `${DOCS}/matchers#money`,
    options: {
      currency: {
        usage: 'currency "USD"',
        text: "The currency when the mark doesn't settle it.",
      },
      mark: {
        usage: "mark required",
        text: "`mark required`: a mark must be there. `mark none`: it must not.",
      },
      marks: { usage: 'marks "$" "USD"', text: "Only these marks count." },
      format: {
        usage: 'format "1.234,56"',
        text: "A number format other than the default.",
      },
      signed: {
        usage: "signed",
        text: "A `-` or `+` in front is allowed, and amounts in brackets are negative.",
      },
      negative: {
        usage: 'negative "DR"',
        text: "Words just after the amount that make it negative.",
      },
    },
  },
  date: {
    usage: "date(order month-first)",
    text: "A day, in numbers like 3/10/26 or with the month's name like 3 Oct 2026, maybe after a weekday. The day must exist.",
    docs: `${DOCS}/matchers#date`,
    options: {
      order: {
        usage: "order day-first",
        text: "The order of dates in numbers: `day-first` or `month-first`.",
      },
      year: {
        usage: "year optional",
        text: "Also reads dates without a year. They get the year that puts them closest to the day the message is read, without going past it.",
      },
    },
  },
  time: {
    usage: "time(12h)",
    text: "A time of day. Without options, 12-hour if an AM or PM word follows it, and 24-hour if not.",
    docs: `${DOCS}/matchers#time`,
    options: {
      "12h": { usage: "12h", text: "Like 2:05 PM, with an AM or PM word." },
      "24h": { usage: "24h", text: "Like 14:05." },
      either: {
        usage: "either",
        text: "12-hour or 24-hour, as it's written. The same as no option.",
      },
      compact: {
        usage: "24h, compact",
        text: "Also reads times without a colon, like 1405.",
      },
      zone: {
        usage: "zone",
        text: "Also reads a time zone just after it, like UTC, +03:00 or GMT+3.",
      },
    },
  },
  phone: {
    usage: 'phone(country "44" trunk "0")',
    text: "A phone number: `+` or `00` and 8 to 15 digits. Some digits may be hidden with `*`, `x` or `•`, as long as four show.",
    docs: `${DOCS}/matchers#phone`,
    options: {
      country: {
        usage: 'country "44" trunk "0"',
        text: "Also reads numbers dialed inside the country, starting with its trunk prefix.",
      },
      digits: { usage: "digits 10..12", text: "How many digits there are." },
    },
  },
  word: {
    usage: "word",
    text: "One word, without the punctuation around it.",
    docs: `${DOCS}/matchers#word`,
    options: {},
  },
  words: {
    usage: "words(1..3)",
    text: "`words(3)` reads exactly three words. `words(1..3)` reads as many as there are, from one to three.",
    docs: `${DOCS}/matchers#word`,
    options: {},
  },
};

export const FUNCTIONS: Record<string, Help> = {
  words: {
    usage: 'words("Corner Cafe Ltd")',
    text: "Counts the words in a text.",
    docs: `${DOCS}/expressions#text`,
  },
  letters: {
    usage: 'letters("A1B2")',
    text: "Only the letters of a text.",
    docs: `${DOCS}/expressions#text`,
  },
  digits: {
    usage: 'digits("A1B2")',
    text: "Only the digits of a text.",
    docs: `${DOCS}/expressions#text`,
  },
  length: {
    usage: 'length("Cafe")',
    text: "How many characters a text has.",
    docs: `${DOCS}/expressions#text`,
  },
  caps: {
    usage: 'caps("ACME 24")',
    text: "True if a text has no lowercase letters.",
    docs: `${DOCS}/expressions#text`,
  },
  upper: {
    usage: 'upper("abc")',
    text: "A text in capitals.",
    docs: `${DOCS}/expressions#text`,
  },
  lower: {
    usage: 'lower("ABC")',
    text: "A text in lowercase.",
    docs: `${DOCS}/expressions#text`,
  },
  trim: {
    usage: 'trim("  Ann  ")',
    text: "A text without spaces at both ends.",
    docs: `${DOCS}/expressions#text`,
  },
  name: {
    usage: 'name("JANE  DOE")',
    text: 'Capitals for names: "JANE  DOE" becomes "Jane Doe".',
    docs: `${DOCS}/expressions#text`,
  },
  replace: {
    usage: 'replace("A-B-C", "-", " ")',
    text: "A text with every copy of one piece replaced by another.",
    docs: `${DOCS}/expressions#text`,
  },
  datetime: {
    usage: 'datetime(asDate("2026-10-03"), time("14:05"), "Europe/Berlin")',
    text: "A moment from a date and a time, in the timezone default or the zone given.",
    docs: `${DOCS}/expressions#time`,
  },
  time: {
    usage: 'time("14:05")',
    text: "A time from text.",
    docs: `${DOCS}/expressions#time`,
  },
  money: {
    usage: "money(12.5)",
    text: "Money from a number, in the default currency or the one given.",
    docs: `${DOCS}/expressions#reading`,
  },
  asMoney: {
    usage: 'asMoney("$12.50")',
    text: "Reads a whole text as money. If any part doesn't fit, the value is none.",
    docs: `${DOCS}/expressions#reading`,
  },
  asNumber: {
    usage: 'asNumber("1,234")',
    text: "Reads a whole text as a number. If any part doesn't fit, the value is none.",
    docs: `${DOCS}/expressions#reading`,
  },
  asDate: {
    usage: 'asDate("10/03/2026", "month-first")',
    text: "Reads a whole text as a date. If any part doesn't fit, the value is none.",
    docs: `${DOCS}/expressions#reading`,
  },
  asTime: {
    usage: 'asTime("2:05 PM")',
    text: "Reads a whole text as a time. If any part doesn't fit, the value is none.",
    docs: `${DOCS}/expressions#reading`,
  },
  asPhone: {
    usage: 'asPhone("+1 555 010 9999")',
    text: "Reads a whole text as a phone number. If any part doesn't fit, the value is none.",
    docs: `${DOCS}/expressions#reading`,
  },
  received: {
    usage: "received()",
    text: "When the message came. Use it for messages that don't say when something happened.",
    docs: `${DOCS}/expressions#time`,
  },
  coalesce: {
    usage: 'coalesce(none, "Unknown")',
    text: "The first value that isn't none.",
    docs: `${DOCS}/expressions#reading`,
  },
};

export const DEFAULTS: Record<string, Option> = {
  currency: {
    usage: 'currency "EUR"',
    text: "The currency of amounts without a mark, or with a mark like `$` that several currencies use.",
  },
  timezone: {
    usage: 'timezone "Europe/Berlin"',
    text: 'The time zone of dates and times that don\'t say theirs. A name, or an offset like "+03:00".',
  },
  dates: {
    usage: "dates month-first",
    text: "The order of dates written in numbers, like 10/3/26. The default is `day-first`.",
  },
  numbers: {
    usage: 'numbers "1.234,56"',
    text: 'How numbers and amounts are written. The default is "1,234.56".',
  },
  months: {
    usage:
      'months "janv" "févr" "mars" "avr" "mai" "juin" "juil" "août" "sept" "oct" "nov" "déc"',
    text: "Month names, January first. The default is English.",
  },
  weekdays: {
    usage: 'weekdays "lun" "mar" "mer" "jeu" "ven" "sam" "dim"',
    text: "Weekday names, Monday first. The default is English.",
  },
  meridiem: {
    usage: 'meridiem "vorm." "nachm."',
    text: "The words for AM and PM.",
  },
  phones: {
    usage: 'phones country "44" trunk "0"',
    text: "Reads phone numbers written the way they're dialed inside the country. Without it, only international numbers are read.",
  },
  pivot: {
    usage: "pivot 1970",
    text: "Two-digit years become the first year from the pivot onward that ends in those digits. The default is 2000.",
  },
};

export function markdown(help: Help | Option, docs?: string): string {
  const parts = ["```helltext", help.usage, "```", "", help.text];
  if (docs) parts.push("", `[Read more](${docs})`);
  return parts.join("\n");
}
