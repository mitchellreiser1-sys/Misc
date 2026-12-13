# Check of the method used to rebuild the Q4 2023 census

CMS did not publish the fourth quarter of 2023 "Average Number of Residents per Day" in its monthly files. The site rebuilds
it from CMS's Payroll Based Journal (PBJ) daily file: MDS census summed over the quarter, divided by the days reported.
To test the method, it was applied to 2026Q2, a quarter CMS did publish (release of 2026-11-01), and compared facility by facility.

| Item | Count |
|---|---|
| Facilities with a published census in the CMS release | 14,623 |
| Facilities in the PBJ daily file | 14,474 |
| Facilities tested (in both) | 14,446 |
| Rebuilt figure equals the published figure to one decimal | 14,440 (99.96%) |
| Not equal | 6 |
| Published census but not in the PBJ file (cannot be rebuilt) | 177 |
| In the PBJ file but no published census | 28 |

## Facilities that did not match

| CCN | Rebuilt | Published | Difference | Days reported |
|---|---|---|---|---|
| 106105 | 16.9 | 21.7 | -4.8 | 91 |
| 145866 | 52.7 | 57.1 | -4.4 | 91 |
| 555718 | 37.9 | 41.0 | -3.1 | 91 |
| 435092 | 35.1 | 35.9 | -0.8 | 91 |
| 345542 | 2.3 | 2.5 | -0.2 | 91 |
| 285308 | 11.3 | 11.4 | -0.1 | 91 |

Limit: the test is on 2026Q2, not on Q4 2023 itself, because CMS published no Q4 2023 figure to compare with. It shows the method
reproduces CMS's figure where one exists; it cannot show that CMS would have published the same Q4 2023 figure.
