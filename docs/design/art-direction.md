# CodeMart art direction: the campus print shop

CodeMart looks like an independent campus print shop. Each part of the application is a printed object that fits its purpose. This page is the brief for the team's Figma file and the reference for the styles in `src/styles.css` (section "Campus print shop art direction").

## Printed objects

| Area | Printed object | Where in the code |
| --- | --- | --- |
| Storefront | **Poster wall**: one oversized, pinned poster per track. Selecting a poster widens it and unrolls its collection below. | `public/home.*` |
| Digital products | **Course jackets**: a front cover (track art, title, instructor, price) and a reverse (summary, facts, purchase action). | `print/jacket.ts` |
| Shopping bag | **Order pad**: lined paper with a red margin, numbered lines, a double-ruled total. | `student/bag.*` |
| Checkout | **Printer and receipt**: the receipt slides out of a printer slot after Laravel confirms the order. | `orders/receipt.*` |
| Accounting copy | **Ledger slip** with a **royalty slip** that unfolds beside the order. | `orders/receipt.*`, `print/royalty-slip.ts` |
| Student purchases | **Bookshelf**: purchased jackets standing on planks, each with a download button. | `student/learning.*` |
| Tuition | **Tear-off tickets**: three connected stubs with perforations, a PAID stamp and a "Pay next" flag. | `student/learning.*` |
| Finance | **Monthly ledger**: ruled rows; selecting one opens its source slip. | `office/office.*` |

## Track identities

| Track | Graphic | Poster colour | Ink |
| --- | --- | --- | --- |
| Web | Oversized braces `{ / }` set in Bricolage Grotesque 800 | `#d4ec5a` | `#344718` |
| Data | Dot plot: columns of dots of varying size and opacity on a baseline | `#b7acec` | `#493d72` |
| Cyber | Ransom-note cutout lettering (CYBER, SEC) on paper, ink and track-colour scraps | `#f2a46d` | `#794b2b` |

The graphics are drawn in code (`print/track-art.ts`) so they scale from a poster to a book spine and need no image downloads. They are decorative and hidden from screen readers; every screen also names the track in text.

## Shared foundations

- **Paper**: `#f5f4ed` with a 6 px dot grain. Cards use `#fdfcf7`; receipts use `#fffffb`.
- **Ink**: `#17231b` for text and rules; `#505d51` for secondary text.
- **Accent**: `#daff55` electric lime (existing brand); stamp red `#b3261e`.
- **Type**: Bricolage Grotesque for display, DM Sans for body text, the system monospace for order numbers, labels and receipts. Prices, dates and order numbers use tabular figures so columns line up.
- **Status** is never colour alone: "Pay next" is a text flag and the ticket is raised; PAID is a stamped word with the date; overdue tickets say "Was due".

## Screens to design (desktop and mobile)

1. Storefront poster wall, with one poster open.
2. Catalog with the sticky track switch; mobile shows jackets in a swipeable row with Previous and Next buttons.
3. Course jacket front and reverse; product page with both sides spread open.
4. Bag as an order pad: normal, processing (printer feeding paper) and failed ("Paper jam" with Try again).
5. Student receipt printing out; Accounting copy with the royalty slip unfolded.
6. My learning: tuition tickets (one paid with stamp, one flagged "Pay next") and the bookshelf.
7. Finance: overview, monthly ledger with an opened source slip.

## Prototype journey

Choose a course on the poster wall → open its jacket → Add to bag → bag (order pad) → Place demo order → receipt prints → Put it on my shelf. In Figma, link the frames in this order with Smart Animate for the jacket flip and the receipt slide.

## Motion and accessibility

| Interaction | Motion | Reduced motion |
| --- | --- | --- |
| Open poster | Poster widens, collection drops in (0.4 s) | Appears at once |
| Open jacket | 3D flip on click, tap, Enter or Space (0.6 s); focus moves to the visible side; the hidden side is `inert` | Instant swap |
| Change track or month | New content slides in from the side of travel (0.34 s); headers and columns stay fixed | No slide |
| Checkout | Printer feeds paper while Laravel works; receipt slides out after success (1.25 s) and a short printer tone plays if sound is on | Finished receipt at once |
| Royalty slip | Unfolds from its left edge (0.5 s) | Appears at once |
| New purchase | Book drops onto the shelf and settles | Already on the shelf |
| Payment | PAID stamp lands with the date Laravel recorded | Stamp shown at once |

Keyboard focus is always visible (3 px outline). Implementation priorities were the course jacket, the split receipt and the tuition ticket; the remaining effects followed once those flows passed.
