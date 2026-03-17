const toDateOnly = (date) => {
  const normalized = new Date(date);
  normalized.setHours(0, 0, 0, 0);
  return normalized;
};

export const calculateStreak = (submissionDays) => {
  const activeDates = new Set(
    submissionDays
      .filter((entry) => entry.problemsSolved > 0)
      .map((entry) => toDateOnly(entry.date).toISOString())
  );

  if (activeDates.size === 0) {
    return 0;
  }

  let streak = 0;
  const cursor = toDateOnly(new Date());

  while (activeDates.has(cursor.toISOString())) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
};

export const calculateConsistencyScore = (history) => {
  if (!history.length) {
    return 0;
  }

  const sorted = [...history].sort((a, b) => new Date(a.date) - new Date(b.date));
  const firstDate = toDateOnly(sorted[0].date);
  const today = toDateOnly(new Date());

  const totalDays = Math.max(1, Math.floor((today - firstDate) / (1000 * 60 * 60 * 24)) + 1);
  const activeDays = sorted.filter((item) => item.problemsSolved > 0).length;

  return Number(((activeDays / totalDays) * 100).toFixed(2));
};

export const buildProgressSeries = (history) => {
  const sorted = [...history].sort((a, b) => new Date(a.date) - new Date(b.date));

  let cumulative = 0;
  return sorted.map((item) => {
    cumulative += item.problemsSolved;
    return {
      date: item.date,
      totalSolved: cumulative,
    };
  });
};
