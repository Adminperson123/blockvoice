# BlockVoice open issues

Started December 12, 2026 at the build day. This is an MVP demo. Everything here is known, out of
scope for the demo, and to be done before real residents or a real city use it.

## Open

### 1. Offensive or unrelated photos

Any photo is accepted and shown in the public feed. A photo added to a report in words is not
checked against that report, so an unrelated or offensive picture can earn the 15 points.

To do: check each photo before it is shown (does it match the kind of problem, is it safe to
show), and let reporters flag a photo.

### 2. Fake reports, and blocking the reporter

A report in words is easy to make up, including at an address someone wants to harass. There is
no way to block a reporter today.

To do: a blocked flag on the reporter that stops new reports, checks and points; a way to flag a
report; hide a blocked reporter's open reports from the feed.

### 3. Confirm the phone number

Sign-up stores a fingerprint of the phone but never proves the person holds it, so one person can
open many accounts with made-up numbers.

To do: send a text code at sign-up and only then allow reports.

## Later

### 4. Credit for corroborating a report

Oscar, December 12: when several reporters report the same problem, the later ones earn less than
the first, but they do earn something for corroborating it. Today a second report of the same
problem is a separate report at full points.

To do: spot a report of the same kind near an open one, attach it as a corroboration, and pay a
smaller amount.

### 5. Evidence from businesses

Oscar, December 12: a business can upload a photo or video of the act as it happens. Not built.

To decide first: who sees the footage. Sending it to the city or police with the report is one
thing. Showing a person in a public feed risks naming the wrong person and retaliation.

### 6. Unanswered reports go to a social media page

Oscar, December 12: when a report has had no action for a set time, about four to six weeks, it
is posted to a social media page so residents can see what is happening in their city. Not built.

## Also open from the build day

- The reporter's own words go into the description when the AI review fails. Links, emails and
  phone numbers are stripped. Hold reports in words back from the city email until a photo is
  added and checked.
- No daily cap on points for adding photos.
- Sign-up messages reveal whether a phone or home address is already enrolled.
- `DEMO_PASSCODE` is not set on the live site, so anyone can spend the API key.
- Email still goes through Resend in the code. Oscar wants all email sent through the BlockVoice
  GoHighLevel sub-account. No test inbox named yet.
- Asked for, not built: an anonymous option for reporters, a weekly summary to the council,
  print and mail, capture of the city's reference number.
