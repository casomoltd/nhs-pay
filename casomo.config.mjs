// Every gate this repo configures, one key each: `personalData` for
// check-personal-data, `privateRefs` for check-private-refs.
const config = {
  personalData: {
    // Test members are invented, and a pension library's members need a date
    // of birth: every one under tests/ is a constructed case (a leap-day
    // birthday, a first-of-the-month placeholder), never a real person's.
    // The statements are the exception: they were printed for real members,
    // so they are scanned like any other file.
    allow: [/^tests\/(?!fixtures\/statements\/)/],
    // A statement prints its dates as DD/MM/YYYY, which the shared rules
    // don't read. Delete this rule once they do.
    rules: [{
      name: 'date of birth',
      re: /\b\d{1,2}\/\d{1,2}\/(?:19|20)\d{2}\b/g,
      // 1 January is the placeholder a redacted page is given, as it is in
      // the shared rules.
      allow: (date) => /^0?1\/0?1\//.test(date),
      context: (before) => /birth|born|\bdob\b/i.test(before),
    }],
  },
  // This repo is public, so it is checked without asking `gh`.
  privateRefs: {visibility: 'public'},
};

export default config;
