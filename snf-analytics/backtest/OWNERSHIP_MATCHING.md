# Change of ownership matching: evidence for each transaction

CMS release 11/01/2026. CMS's Skilled Nursing Facility Change of Ownership file has 5,340 rows.

| Tier | Transactions |
|---|---|
| Exact CCN match | 5,285 |
| Supported match | 48 |
| Possible match, not confirmed | 0 |
| Unmatched to a current CCN | 7 |
| **Total** | **5,340** (ties to the file) |

## Why some transactions are not an exact match

For about 1% of rows the buyer CCN in CMS's file is the facility's six-character CCN followed by a letter (475020B) or by 001 (335528001).
CMS's data dictionary and data guidance define the CCN as a six-digit number and do not explain the suffix, and CMS publishes no crosswalk.
The same identifiers appear in CMS's Skilled Nursing Facility Enrollments file, which carries an address for each enrollment.
A suffix is never simply removed. A transaction is matched to a facility only when:

1. the first six characters are a CCN in the current release;
2. the buyer's legal name is exactly the facility's Legal Business Name in Provider Information; and
3. the address on the buyer's Medicare enrollment is the facility's address: house number, street, city, state and ZIP.
   Where the house number, street name and state agree and exactly one of street type, city or ZIP differs, the facility's ownership file
   must also show an association dated the transaction's effective date.

Legal name and ownership date without an enrollment address is a possible match only, and is not added to a facility's history.

## Checks on the rule

| Check | Result |
|---|---|
| Wrong pairings tested with the address rule (an enrollment's address against a different facility) | 507 tested, 0 agreed |
| Wrong pairings tested with legal name and ownership date only (not used to link) | 5,284 tested, 30 agreed |
| Transactions after linking, and distinct transactions | 5,340 and 5,340 |
| Supported facilities that also have an exact-CCN transaction | 0 |
| Facilities with more than one supported transaction | 0 |

## Supported matches that needed the ownership date

| Identifier in CMS file | Facility | Enrollment address | Facility address | What differs |
|---|---|---|---|---|
| 025025A | CENTENNIAL POST ACUTE (025025) | 9100 CENTENNIAL CIR, ANCHORAGE, AK 99504 | 9100 CENTENNIAL DRIVE, ANCHORAGE, AK 99504 | street type |
| 395166B | AVENTURA AT PEMBROOKE (395166) | 1130 W CHESTER PIKE, WEST CHESTER, PA 19382 | 1130 WEST CHESTER PIKE, WEST CHESTER, PA 19380 | ZIP code |
| 505463A | MADISON POST ACUTE (505463) | 2520 MADISON ST, EVERETT, WA 98203 | 2520 MADISON, EVERETT, WA 98203 | street type |

In each of these the buyer is exactly the facility's legal name and the ownership file has an association dated the effective date.

Enrollment found by identifier instead of enrollment ID: 245244A (CURA OF LONG PRAIRIE).
For these the enrollment named on the transaction has since left CMS's Enrollments file; the facility's current enrollment under the same identifier supplies the address.

## All supported matches

| Identifier in CMS file | Matched CCN | Facility | Effective date | Buyer = legal name | Ownership date | Evidence |
|---|---|---|---|---|---|---|
| 025025A | 025025 | CENTENNIAL POST ACUTE | 08/01/2024 | CENTENNIAL SNF HEALTHCARE LLC | Yes | exact legal name, ownership date, and enrollment address (same house number and street; the street type on the enrollment differs) |
| 075201B | 075201 | WEST HAVEN CENTER FOR NURSING & REHABILITATION | 11/01/2021 | WEST HAVEN CENTER FOR NURSING & REHABILITATION LLC | Yes | exact legal name and enrollment address and ownership date |
| 075250A | 075250 | PARKVILLE CARE CENTER | 01/25/2019 | UNIVERSAL HEALTHCARE HOLDINGS LLC | Yes | exact legal name and enrollment address and ownership date |
| 085002001 | 085002 | EXCELCARE AT WILMINGTON LLC | 10/01/2024 | EXCELCARE AT WILMINGTON LLC | Yes | exact legal name and enrollment address and ownership date |
| 085034001 | 085034 | EXCELCARE AT LEWES LLC | 10/01/2024 | EXCELCARE AT LEWES LLC | Yes | exact legal name and enrollment address and ownership date |
| 105623A | 105623 | WEST GABLES HEALTH CARE CENTER | 12/01/2020 | WEST GABLES OPERATOR LLC | Yes | exact legal name and enrollment address and ownership date |
| 145811A | 145811 | ARCADIA CARE PEORIA HEIGHTS | 08/01/2024 | PEORIA HEIGHTS NURSING AND REHAB LLC | Yes | exact legal name and enrollment address and ownership date |
| 185316A | 185316 | Princeton Nursing & Rehabilitation | 10/01/2019 | PRINCETON KY OPCO LLC | Yes | exact legal name and enrollment address and ownership date |
| 225134B | 225134 | Foremost at Sharon LLC | 09/01/2020 | FOREMOST AT SHARON LLC | Yes | exact legal name and enrollment address and ownership date |
| 225147A | 225147 | SAUGUS CENTER | 09/03/2024 | LINCOLN ROAD OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 225198A | 225198 | TWIN OAKS CENTER | 09/03/2024 | LOCUST STREET OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 225229A | 225229 | MAPLEWOOD CENTER | 09/03/2024 | MORRILL PLACE OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 225380A | 225380 | Vantage at Westfield LLC | 12/01/2023 | VANTAGE AT WESTFIELD LLC | Yes | exact legal name and enrollment address and ownership date |
| 225382A | 225382 | THE GUARDIAN CENTER | 08/01/2022 | GUARDIAN SNF OPERATIONS BHC | Yes | exact legal name and enrollment address and ownership date |
| 225449A | 225449 | HATHORNE HILL REHABILITATION AND HEALTHCARE CENTER | 08/01/2024 | HATHORNE SNF OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 225533A | 225533 | WACHUSETT MANOR | 12/01/2020 | WACHUSETT REHABILITATION AND NURSING CENTER LLC | No | exact legal name and enrollment address |
| 245244A | 245244 | CURA OF LONG PRAIRIE | 11/16/2022 | PREMIER HEALTHCARE MANAGEMENT OF LONG PRAIRIE LLC | Yes | exact legal name and enrollment address and ownership date |
| 245258B | 245258 | FRANCISCAN HEALTH CENTER | 08/01/2023 | DULUTH HEALTH SERVICES | Yes | exact legal name and enrollment address and ownership date |
| 245295B | 245295 | THE EMERALDS AT ST PAUL LLC | 02/01/2019 | THE EMERALDS AT ST PAUL, LLC | Yes | exact legal name and enrollment address and ownership date |
| 245365B | 245365 | CERENITY MARIAN OF ST PAUL LLC | 12/15/2017 | CERENITY-MARIAN OF ST. PAUL, LLC | Yes | exact legal name and enrollment address and ownership date |
| 245396A | 245396 | CURA OF MELROSE | 01/23/2024 | CURA OF MELROSE LLC | Yes | exact legal name and enrollment address and ownership date |
| 245410B | 245410 | CURA OF WILLMAR | 03/19/2024 | CURA OF WILLMAR LLC | Yes | exact legal name and enrollment address and ownership date |
| 245454C | 245454 | CURA OF SANDSTONE | 05/17/2017 | PREMIER HEALTHCARE MANAGEMENT OF SANDSTONE LLC | Yes | exact legal name and enrollment address and ownership date |
| 245483B | 245483 | THE NORTH SHORE ESTATES LLC | 07/14/2016 | THE NORTH SHORE ESTATES LLC | No | exact legal name and enrollment address |
| 245495C | 245495 | THE EMERALDS AT GRAND RAPIDS LLC | 02/01/2019 | THE EMERALDS AT GRAND RAPIDS, LLC | Yes | exact legal name and enrollment address and ownership date |
| 315111A | 315111 | PREFERRED CARE AT HAMILTON | 09/01/2019 | HAMILTON OPERATOR, LLC | Yes | exact legal name and enrollment address and ownership date |
| 315228A | 315228 | COMPLETE CARE AT COURT HOUSE, LLC | 07/01/2021 | COMPLETE CARE AT COURT HOUSE LLC | Yes | exact legal name and enrollment address and ownership date |
| 335331001 | 335331 | Granville Center for Rehabilitation and Nursing | 10/01/2017 | IR OPERATIONS ASSOCIATES, LLC | Yes | exact legal name and enrollment address and ownership date |
| 335377001 | 335377 | TROY VICTORIAN REHABILITATION & NURSING CARE CNTR | 03/01/2020 | TROY DIAMOND OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 335390001 | 335390 | Surge Rehabilitation and Nursing LLC | 01/01/2017 | SURGE REHABILITATION AND NURSING LLC | Yes | exact legal name and enrollment address and ownership date |
| 335392001 | 335392 | CROWN PARK REHABILITATION AND NURSING CENTER | 08/19/2016 | CCRNC LLC | No | exact legal name and enrollment address |
| 335439001 | 335439 | The Pearl Nursing Center of Rochester | 04/07/2020 | THE PEARL NURSING CENTER OF ROCHESTER LLC | Yes | exact legal name and enrollment address and ownership date |
| 335528001 | 335528 | PLATTSBURGH REHABILITATION AND NURSING CENTER | 01/01/2016 | PRNC OPERATING LLC | Yes | exact legal name and enrollment address and ownership date |
| 335534001 | 335534 | SALAMANCA REHABILITATION & NURSING CENTER | 01/01/2023 | SARNC OPERATING LLC | Yes | exact legal name and enrollment address and ownership date |
| 335641001 | 335641 | HOUGHTON REHABILITATION & NURSING CENTER | 01/01/2023 | HORNC OPERATING LLC | Yes | exact legal name and enrollment address and ownership date |
| 395166B | 395166 | AVENTURA AT PEMBROOKE | 12/01/2018 | AVENTURA AT PEMBROOKE LLC | Yes | exact legal name, ownership date, and enrollment address (same house number and street; the ZIP code on the enrollment differs) |
| 395203B | 395203 | AVENTURA AT PROSPECT | 12/01/2018 | AVENTURA AT PROSPECT LLC | Yes | exact legal name and enrollment address and ownership date |
| 395366C | 395366 | PINE RUN HEALTH CENTER | 08/24/2023 | PINE RUN VILLAGE, INC | Yes | exact legal name and enrollment address and ownership date |
| 395545B | 395545 | ACCELA REHAB AND CARE CENTER AT SPRINGFIELD | 02/22/2022 | PAPERMILL ACQUISITION LLC | Yes | exact legal name and enrollment address and ownership date |
| 475014B | 475014 | Premier Rehab and Healthcare at Burlington | 12/18/2024 | 300 PEARL STREET OPCO LLC | Yes | exact legal name and enrollment address and ownership date |
| 475019B | 475019 | St. Johnsbury Center for Living and Rehabilitation | 12/18/2024 | 1248 HOSPITAL DRIVE OPCO LLC | Yes | exact legal name and enrollment address and ownership date |
| 475020B | 475020 | Premier Rehab and Healthcare at Berlin | 12/18/2024 | BERLIN OPERATIONS LLC | Yes | exact legal name and enrollment address and ownership date |
| 475025B | 475025 | Springfield Center for Living and Rehabilitation | 12/18/2024 | 105 CHESTER ROAD OPCO LLC | Yes | exact legal name and enrollment address and ownership date |
| 475027B | 475027 | Mission Care at Bennington | 09/12/2024 | BENNINGTON CARE CENTER, LLC | Yes | exact legal name and enrollment address and ownership date |
| 475037B | 475037 | Barre Gardens Nursing and Rehab, LLC | 05/01/2017 | BARRE GARDENS NURSING AND REHAB LLC | No | exact legal name and enrollment address |
| 505372A | 505372 | REGENCY CANYON LAKES REHAB AND NURSING CENTER | 06/01/2016 | MBB KENNEWICK LLC | Yes | exact legal name and enrollment address and ownership date |
| 505417B | 505417 | CASCADES OF ST ANNE | 10/01/2024 | CASCADES AT THORNTON CREEK LLC | Yes | exact legal name and enrollment address and ownership date |
| 505463A | 505463 | MADISON POST ACUTE | 05/01/2024 | EVERETT POST ACUTE, LLC | Yes | exact legal name, ownership date, and enrollment address (same house number and street; the street type on the enrollment differs) |

## Possible matches, not confirmed

None in this release.

## Unmatched to a current CCN

The identifier is not a CCN in this release. That alone does not show the facility closed.

| Identifier | Effective date | Buyer | Doing business as | Buyer's enrollment state |
|---|---|---|---|---|
| 145743 | 01/28/2019 | RESILIENCE HEALTHCARE - WEST SUBURBAN MEDICAL CENTER, LLC | WEST SUBURBAN MEDICAL CENTER | IL |
| 155857 | 09/01/2022 | REHAB MANAGEMENT GROUP LLC | TRANQUILITY NURSING AND REHAB | IN |
| 155857 | 04/01/2025 | REHAB MANAGEMENT GROUP LLC | TRANQUILITY NURSING AND REHAB | IN |
| 185142 | 10/01/2019 | MAYFIELD KY OPCO LLC | MAYFIELD HEALTH AND REHABILITATION | KY |
| 245289 | 01/01/2021 | THE TERRACE AT CRYSTAL LLC |  | MN |
| 271812 | 05/01/2024 | BIGHORN VALLEY HEALTH CENTER INCORPORATED | ONE HEALTH - COMMUNITY HEALTH PARTNERS | MT |
| 271841 | 05/01/2024 | BIGHORN VALLEY HEALTH CENTER INCORPORATED | ONE HEALTH - WEST YELLOWSTONE | MT |
