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

## Fares, maps, the agent and booking files

Changed:

| Found | Now |
| --- | --- |
| The agent could empty a trip and then change dates the traveler had stated, without asking | Whether a trip is empty is judged from the start of the turn, in the shared engine |
| Long numbers written with slashes, long dashes or a letter in front stayed in the names of companies | Everything with six digits or more is taken out, and the booking code itself. A flight number has to look like one |
| A file was deleted too early when only some of its bookings were confirmed, or late and then undone | It waits a full day after the last booking stopped using it |
| Bookings that could not be read, and more than ten in a file, vanished without a word | The first ten are kept, and the traveler is asked to compare the others with the file |
| A small PDF could unpack into a lot of memory many times at once | One is opened at a time, for at most five seconds |
| One person could use up the free Google calls of a month, or the money of a day | A share per person of both. Opening hours are remembered for six hours |
| An odd answer of Google or one odd fare made the whole request fail | It counts as no answer; the other fares stay |
| Fares found for the old dates were recorded after the traveler changed them | They are compared with the trip in the same transaction |
| The guard against loops also stopped a second look at the plan | Reading the plan is always allowed, and any change starts the guard anew |
| A stop before the landing or after the flight home was accepted when no ride was known | It is refused with the time of the flight |
| A new message during a first draft left the rest of the days empty | They are planned in the same turn, as on the mock |
| A question that names a city showed the steps of a draft | Steps wait for the first change unless the message is clearly a plan. None follow a question to the traveler |
| Days with only a flight were offered as free | A free day is one with nothing but a bed, as on the mock |
| Dates that were stated became assumed when only the length changed | They stay stated |
| Estimates for a whole group were multiplied for more people | Transport is left out, and the agent is told what was recounted |
| A stop was blamed for a clash elsewhere on its day | Only when the problem names it or it lies between the two |
| Two searches at once could block each other while storing coordinates | Rows are written in one order |
| “Today” was still yesterday until seven in the morning | The date in Jakarta |
| Opening hours could be found by asking for many times | Half hours, four at a time |
| Labels went to the model unquoted in two messages; links of sources were checked loosely | Short names only; the check of the contract |

Declined, with the reason:

| Proposal | Reason |
| --- | --- |
| A message of its own for bookings of a file that could not be read | It needs a new field and a change of the page. The request to compare says it within the contract |
| Keep the share of a person in the database | The daily limit for everyone is stored. After a restart a person starts again, within that limit |
| Send what web research found to Gemini only | The agent has to use it to answer. ADR 0009 names the open question about the terms |

## Explore, publishing and copies

Changed:

| Found | Now |
| --- | --- |
| A photo of a stop that was deleted was not on the page, but its file was public | Only photos of the snapshot are checked and copied |
| Interests and destinations were not searched for numbers and addresses, and unusual digits or invisible characters got past | All public texts are searched, after they are brought into one form |
| Dates and amounts counted as long numbers | They are left out of the count |
| “Train from Jakarta” showed the home city of someone who goes over land | A neutral label, in the shared engine |
| The title of a stranger's trip became part of the message to the agent | A fixed sentence |
| A check that failed on the disk waited for the hourly sweep, and each sweep paid for the model again | Tries with growing pauses, and one verdict |
| After three failed tries the trip was silently private | It waits in `checking` for up to a day, as the PRD asks |
| A refusal about a stop could not be cleared by changing the stop | It ends with the next change of the trip |
| An operator who was a moment slower than the owner hid nothing | The story is read again under the lock, and hiding also blocks a trip that is offline |
| When the answer to a commit was lost, photos of a public page were deleted | Only the sweep deletes after an error, and it asks the database |
| Restoring a stop of a copy kept the place of its replacement | The place is dropped |
| The model saw smaller photos than visitors, and one answer covered words and photos | 1,536 pixels, and two questions |
| Publishing did not count towards the share of a person | Every question to Gemini does |
| Photos of a hidden curated trip stayed public | They are deleted, and the importer does not bring them back |
| Copies of one's own trip made it popular | Only copies by others count |

Declined, with the reason:

| Proposal | Reason |
| --- | --- |
| Give a reason together with `private` when a check was given up | The page does not show one for this state. It is in the follow-up work of ADR 0010 |
| A new migration for each change of a table | Nothing is deployed and the branch is not merged, so `0001_init.sql` is still one file. From the first deployment on it stays as it is |
| Show a card that moves up between two pages of “most copied” | It is seen after a reload and never twice. Freezing the order for each visitor is not worth it |
