# Dev plan: 7 Dec playtest

Played the merged game (`df9d62f`) as four people: Maya on a 390px phone, Nina on the Daily Board, Raj on a desktop, and Leo trying to open a room. This is the list of what broke, what is already fixed, and what this branch changes.

## Already in the build

- UTC Daily Board, the new link preview, and cookieless analytics (off until `VITE_ANALYTICS` is set).
- The 4 Dec playtest list: deals that stay open long enough to accept, the duration countdown, the rival picker, illegal-placement toasts, and the log no longer covering the board at 800px.
- Phone seats in a two-by-two grid, bot lines that wrap, a three-line setup prompt, the home parody line, and Share on LinkedIn.

## Fix in this branch

1. **Trade panel covers the phone board.** At 390px the panel grows up from the dock and sits on the island. A tap in the middle of the board hits the panel. On a narrow screen the trade sheet is capped and scrolls, and it stays above the dock.
2. **Toasts cover founder names.** A B2B line sat on the second row of seats, so "Jeff Bezos" read as "Jeff Bezo". On a phone the toast sits under the seats and wraps.
3. **Build hints are cut off.** Buttons showed "Need 1 Co..." and "Need 1 Cod...". The need line wraps onto two lines instead of ending in an ellipsis.
4. **Seed Round log skips Features.** The log recorded every Funding and never the Feature placed beside it, while the prompt tells you to place both. Placing a Feature in the seed round now writes the same "ships a Feature" line as a later build.
5. **A blocked roll says nobody collects.** `Steve Jobs rolls 10 → nobody collects` was followed by a second line about the Hack. When the Hack is why nobody is paid, that reason is in the roll line.
6. **A bad challenge link is silent.** `?c=` that does not decode looked like a normal home screen. The home screen now says the link is not valid.

## Checked and left alone

- Daily #7 and "New board in 12h 43m" were correct for 7 Dec 2026 UTC.
- Seed order was a snake (first pass, then the reverse). "1 User" was singular.
- `?demo` for 8 seconds did not log ReadPixels. A desktop solo game did not throw.
- With no room server, Create a room says it is waking the room server and keeps trying.
- An Open Market trade was not completed. The hand never held 4 of one resource before the panel opened. A 7 that forces a discard, a term sheet that expires, and a full game to IPO were not reached.

## Not a code change

The public site is still the Render Free URL. Cloudflare Pages, `ALLOWED_ORIGINS`, and the 10-minute keep-alive still need the owner's accounts. Do not send `unicornist.onrender.com` as the launch link.
