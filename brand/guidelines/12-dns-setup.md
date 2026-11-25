---
title: DNS setup
section: Product
---
{{asset screens/dns-light}}

DNS setup is a trail.

- **The steps run down the left:** Server address, Domain ownership, Incoming mail, SPF, DKIM, DMARC, Reverse DNS. Each one that matches is a solid stone. The next one carries the blaze and a **Next** tag. Those still to come are dashed outlines.
- **The open step explains itself** in a sentence: what was found, what is suggested, and the exact record with **Copy**, its name and its type.
- **One action per state:** "I've updated it, check again", or "Keep the current record".
- **Statuses use the app's own words:** Matches, Review, Missing, Not checked.
  - "Matches" means the same in Mail transport. Today it reads "Available" there.
  - An expiring certificate says "Expires in 12 days", not "Needs a value".

{{asset screens/dns-dark}}

{{asset motion/motion-spec}}

When a record starts to match:

1. Its stone lands with a short settle.
2. 200 ms later, the blaze moves to the next step.
