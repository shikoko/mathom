# Security

## Reporting a problem

Please don't report security problems in a public issue. Report them privately
instead:

1. Open the repository's [**Security** tab](https://github.com/shikoko/mathom/security).
2. Choose **Report a vulnerability**.
3. Describe the problem, how to reproduce it, and what someone could do with it.

Only the maintainer sees the report, and the aim is to reply within a week.
Once it's fixed, you'll be credited in the release notes and the advisory,
unless you'd rather not be.

## Supported versions

MATHOM has no releases yet, so fixes go into `develop`. Once there are
releases, fixes go into the latest one, and older versions aren't patched, so
please check that a problem still happens in the latest release.

## What counts

MATHOM keeps a record of what people own and where, with their receipts and
papers, so we'd especially like to hear about:

- **Files you add:** a photo, receipt or other file that, when added to an
  item or opened from it, makes MATHOM run something, or read or write files
  outside its library folder.
- **The app's window:** a way for anything in a library (item names, notes,
  fields, tags, place names, file names) to run script in the app, or to get
  past its content security policy.
- **Links:** a way to make MATHOM open anything other than a web address from
  a link field.
- **Libraries you don't trust:** a library folder or database that makes
  MATHOM run something or touch files outside it when it's opened.
- **Updates, once there are releases:** anything that could make MATHOM
  install an update that isn't signed with the project's key.

## What doesn't count yet

The library isn't encrypted yet: anyone who can read your user folder can read
it, as with most files on your computer. Encryption is planned along with
backup and sync. Until then, problems that need someone to already have access
to your user account aren't treated as vulnerabilities, though ideas for making
the library safer are welcome as issues.
