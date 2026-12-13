"""Change tracking between two CMS releases, from published values only."""
from .history import F

SFF_LABEL = {0: "None", 1: "SFF Candidate", 2: "SFF"}
RATINGS = [("overall", "Overall rating"), ("health", "Health inspection rating"),
           ("staffing", "Staffing rating"), ("qm", "Quality measure rating")]


def diff(prev, cur, pen_before=None, pen_now=None):
    # pen_before / pen_now: {ccn: [[fine ids], [payment denial keys]]} for the two releases, when on hand
    """Return a list of [ccn, type, old, new] records.

    Types: overall/health/staffing/qm (rating changed, None means not rated),
    sff (status changed), abuse (icon gained or removed), chow (newly flagged as
    changed ownership), ij (more immediate jeopardy citations than last release),
    harm (more actual harm citations than last release),
    fines (more fines than last release; old and new are dollar totals),
    denials (more payment denials), added, dropped.
    """
    out = []
    for ccn, c in cur.items():
        p = prev.get(ccn)
        if p is None:
            out.append([ccn, "added", None, None])
            continue
        for key, _ in RATINGS:
            if p[F[key]] != c[F[key]]:
                out.append([ccn, key, p[F[key]], c[F[key]]])
        if p[F["sff"]] != c[F["sff"]]:
            out.append([ccn, "sff", SFF_LABEL[p[F["sff"]]], SFF_LABEL[c[F["sff"]]]])
        if p[F["abuse"]] != c[F["abuse"]]:
            out.append([ccn, "abuse", bool(p[F["abuse"]]), bool(c[F["abuse"]])])
        if c[F["chow"]] and not p[F["chow"]]:
            out.append([ccn, "chow", False, True])
        if c[F["ij"]] > p[F["ij"]]:
            out.append([ccn, "ij", p[F["ij"]], c[F["ij"]]])
        if c[F["harm"]] > p[F["harm"]]:
            out.append([ccn, "harm", p[F["harm"]], c[F["harm"]]])
        # A new penalty is one whose Fine ID (or, for a payment denial, whose dates) was not in
        # the prior release. This catches a new fine even when an older one left the three-year
        # window at the same time, when it carries an older date, or when it shares a date with
        # another fine. A revised amount on an existing Fine ID is not a new fine. Without the
        # prior release's penalty records, fall back to comparing counts.
        if pen_before is not None and pen_now is not None:
            was, now = pen_before.get(ccn) or [[], []], pen_now.get(ccn) or [[], []]
            new_fine = bool(set(now[0]) - set(was[0]))
            new_denial = bool(set(now[1]) - set(was[1]))
        else:
            new_fine, new_denial = c[F["fines"]] > p[F["fines"]], c[F["denials"]] > p[F["denials"]]
        if new_fine:
            out.append([ccn, "fines", p[F["fine_total"]], c[F["fine_total"]]])
        if new_denial:
            out.append([ccn, "denials", p[F["denials"]], c[F["denials"]]])
    for ccn in prev:
        if ccn not in cur:
            out.append([ccn, "dropped", None, None])
    return out


def summarize(changes):
    s = {"up": 0, "down": 0}
    for _, kind, old, new in changes:
        s[kind] = s.get(kind, 0) + 1
        if kind == "overall" and old is not None and new is not None:
            s["up" if new > old else "down"] += 1
    return s
