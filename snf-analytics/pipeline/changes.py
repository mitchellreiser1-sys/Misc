"""Change tracking between two CMS releases, from published values only."""
from .history import F

SFF_LABEL = {0: "None", 1: "SFF Candidate", 2: "SFF"}
RATINGS = [("overall", "Overall rating"), ("health", "Health inspection rating"),
           ("staffing", "Staffing rating"), ("qm", "Quality measure rating")]


def diff(prev, cur, pen=None, cites=None):
    # pen: extras.penalty_details(...) and cites: extras.citation_details(...) for the two releases, or None
    # when the prior release's records are not on hand (then counts are compared instead).
    """Return a list of [ccn, type, old, new] records.

    Types: overall/health/staffing/qm (rating changed, None means not rated),
    sff (status changed), abuse (icon gained or removed), chow (newly flagged as
    changed ownership), ij (more immediate jeopardy citations than last release),
    harm (more actual harm citations than last release),
    fines (more fines than last release; old and new are dollar totals),
    denials (a new payment denial), fine_rev (the amount of an existing fine changed; old and new
    are the totals of the revised fines), denial_rev (the length of an existing denial changed;
    old and new are days), added, dropped.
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
        # Serious citations are compared record by record (facility, survey date, tag), so a new
        # citation is found even when an older one left the three-cycle window in the same
        # release. A citation raised to immediate jeopardy counts as a new immediate jeopardy.
        if cites is not None:
            events = cites.get(ccn) or []
            new_ij = any(e[2] in "JKL" for e in events)
            new_harm = any(e[2] in "GHI" for e in events)
        else:
            new_ij, new_harm = c[F["ij"]] > p[F["ij"]], c[F["harm"]] > p[F["harm"]]
        if new_ij:
            out.append([ccn, "ij", p[F["ij"]], c[F["ij"]]])
        if new_harm:
            out.append([ccn, "harm", p[F["harm"]], c[F["harm"]]])
        # Penalties are compared event by event: a fine by its CMS Fine ID, a payment denial by
        # its penalty date and start date. A changed amount or length on an existing penalty is
        # a revision, reported separately, not a new penalty.
        if pen is not None:
            if pen["new_fines"].get(ccn):
                out.append([ccn, "fines", p[F["fine_total"]], c[F["fine_total"]]])
            if pen["new_denials"].get(ccn):
                out.append([ccn, "denials", p[F["denials"]], c[F["denials"]]])
            rev = pen["revised_fines"].get(ccn)
            if rev:
                out.append([ccn, "fine_rev", sum(x[1] for x in rev), sum(x[2] for x in rev)])
            drev = pen["revised_denials"].get(ccn)
            if drev:
                out.append([ccn, "denial_rev", drev[0][2], drev[0][3]])
        else:
            if c[F["fines"]] > p[F["fines"]]:
                out.append([ccn, "fines", p[F["fine_total"]], c[F["fine_total"]]])
            if c[F["denials"]] > p[F["denials"]]:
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
