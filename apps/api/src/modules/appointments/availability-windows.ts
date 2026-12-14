type HoursBlock = { startMinute: number; endMinute: number };

export function availableStartWindows(
  shifts: readonly HoursBlock[],
  openingHours: HoursBlock,
  durationMinutes: number,
  earliestMinute: number,
  occupied: readonly HoursBlock[] = [],
) {
  const blocks: HoursBlock[] = [];
  for (const shift of [...shifts].sort(
    (a, b) => a.startMinute - b.startMinute,
  )) {
    const startMinute = Math.max(
      shift.startMinute,
      openingHours.startMinute,
      earliestMinute,
    );
    const endMinute = Math.min(shift.endMinute, openingHours.endMinute);
    if (startMinute >= endMinute) continue;

    const previous = blocks.at(-1);
    if (previous && startMinute <= previous.endMinute) {
      previous.endMinute = Math.max(previous.endMinute, endMinute);
    } else {
      blocks.push({ startMinute, endMinute });
    }
  }

  const busy = [...occupied].sort((a, b) => a.startMinute - b.startMinute);
  const free = blocks.flatMap(({ startMinute, endMinute }) => {
    const ranges: HoursBlock[] = [];
    let cursor = startMinute;
    for (const block of busy) {
      if (block.endMinute <= cursor) continue;
      if (block.startMinute >= endMinute || cursor >= endMinute) break;
      if (block.startMinute > cursor)
        ranges.push({ startMinute: cursor, endMinute: block.startMinute });
      cursor = Math.max(cursor, block.endMinute);
    }
    if (cursor < endMinute) ranges.push({ startMinute: cursor, endMinute });
    return ranges;
  });

  return free
    .filter(
      ({ startMinute, endMinute }) =>
        endMinute - startMinute >= durationMinutes,
    )
    .map(({ startMinute, endMinute }) => ({
      earliestStart: startMinute,
      latestStart: endMinute - durationMinutes,
      endsBy: endMinute,
    }));
}

export function excludeStart(
  windows: ReturnType<typeof availableStartWindows>,
  minute: number,
) {
  return windows.flatMap((window) => {
    if (minute < window.earliestStart || minute > window.latestStart)
      return [window];
    const alternatives = [];
    if (window.earliestStart < minute)
      alternatives.push({ ...window, latestStart: minute - 1 });
    if (minute < window.latestStart)
      alternatives.push({ ...window, earliestStart: minute + 1 });
    return alternatives;
  });
}
