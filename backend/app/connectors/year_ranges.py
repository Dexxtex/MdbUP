"""Year partitions for source pagination.

Both public catalogues misbehave past a few pages: JustWatch stops answering
after item #1999, TMDb caps discover at page 500 and, sorted by popularity,
re-ranks between page requests so pages overlap and titles go missing. The
connector therefore walks release-year ranges, splitting a range in half while
it is too big for a single stable walk.

The cursor carries the pending ranges and the offset inside the first one, so a
page fetch stays stateless and resumable from the cursor alone.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class YearRanges:
    """Cursor for partitioned pagination: current range first, then pending ones.

    Serialized as ``"1900-2030|1966-2030:300"``: the ranges still to walk and the
    offset inside the first one.
    """

    ranges: tuple[tuple[int, int], ...]
    offset: int = 0

    @classmethod
    def start(cls, year_from: int, year_to: int) -> YearRanges:
        return cls(((int(year_from), int(year_to)),), 0)

    @classmethod
    def parse(cls, raw: str | None, year_from: int, year_to: int) -> YearRanges:
        if not raw:
            return cls.start(year_from, year_to)
        try:
            ranges_part, offset_part = raw.rsplit(":", 1)
            ranges: list[tuple[int, int]] = []
            for chunk in ranges_part.split("|"):
                lo_text, hi_text = chunk.split("-", 1)
                lo, hi = int(lo_text), int(hi_text)
                if lo > hi:
                    raise ValueError("range invertito")
                ranges.append((lo, hi))
            if not ranges:
                raise ValueError("nessun range")
            return cls(tuple(ranges), max(0, int(offset_part)))
        except (AttributeError, TypeError, ValueError):
            return cls.start(year_from, year_to)

    def serialize(self) -> str:
        body = "|".join(f"{lo}-{hi}" for lo, hi in self.ranges)
        return f"{body}:{self.offset}"

    def advance(self) -> YearRanges | None:
        """Move to the next pending range, or ``None`` when the walk is done."""
        if len(self.ranges) <= 1:
            return None
        return YearRanges(self.ranges[1:], 0)

    def split(self, mid: int) -> YearRanges:
        """Split the current range in two, keeping the pending ones after them."""
        lo, hi = self.ranges[0]
        return YearRanges(((lo, mid), (mid + 1, hi)) + self.ranges[1:], 0)

    def with_offset(self, offset: int) -> YearRanges:
        return YearRanges(self.ranges, max(0, offset))
