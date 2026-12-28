# Reviews of the backend

Two independent reviewers read each part of the backend once it was done, one for the contract and concurrency, one for security and
quality. This page keeps what they changed and what was declined, so nobody has to find it again.

## Database, sign-in, trips, undo, proposals and runs

Changed:

| Found | Now |
| --- | --- |
| A database connection lost inside a transaction ended the process | The error is taken; the request or run fails alone |
| A run whose end could not be stored stayed active and blocked its trip | The end is tried again until it is stored |
| A read that overtook an edit let the agent write over a newer edit of the traveler | An edit counts from what was known when it was asked for |
| After a proposal was staged, the agent could go on changing the plan | Further edits of that turn are refused |
| Streams of pages that were closed at a bad moment stayed in memory | They end; a slow reader is waited for only while it is there |
| Deleting a trip while a message arrived left an agent at work | One transaction stops the run, takes the public page offline and deletes |
| Undo, then approve: the page said “Taken back” about a change that was live | Approving clears the mark, in the API, the mock and the page |
| The receipt of a turn counted what the traveler spent meanwhile | Amounts compare the plan with the same plan without the turn (`turnReceipt`) |
| Events could follow the last one when two servers overlap | A run that has ended accepts no event |
| Stop and send stopped the answer and then refused the message | The limit is checked first |
| A trip could grow without end; `returnTo` had no limit | 400 stops and bookings, 1 million characters; 2,000 characters |
| Production started without HTTPS, with development settings | It refuses to start |
| Proposals of others had another 404 than unknown ones; a NUL character or a broken address answered 503 | Same answer; 400 or 404 |

Declined, with the reason:

| Proposal | Reason |
| --- | --- |
| Ask before an unfinished request from another browser is carried out | It needs a new step in the page. The link is meant for people who move from an app's own browser to their real one. To decide when the web app is connected: a stranger's link could start a trip in the account of whoever opens it, once per link |
| A limit on every address outside the registry | Many judges share one address. Streams are limited per person, the answer of `/api/ready` is kept for two seconds, and a callback without a valid state costs one query |
