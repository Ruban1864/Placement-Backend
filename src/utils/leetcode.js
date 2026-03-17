import axios from "axios";

const LEETCODE_QUERY = `
  query getUserProfile($username: String!) {
    matchedUser(username: $username) {
      username
      submitStatsGlobal {
        acSubmissionNum {
          difficulty
          count
        }
      }
      userCalendar {
        submissionCalendar
      }
    }
  }
`;

export const fetchLeetCodeStats = async (username) => {
  const endpoint = process.env.LEETCODE_GRAPHQL_URL || "https://leetcode.com/graphql";

  const response = await axios.post(
    endpoint,
    {
      query: LEETCODE_QUERY,
      variables: { username },
      operationName: "getUserProfile",
    },
    {
      headers: {
        "Content-Type": "application/json",
        Referer: `https://leetcode.com/${username}/`,
      },
      timeout: 15000,
    }
  );

  if (response.data?.errors?.length) {
    const firstMessage = response.data.errors[0]?.message || "LeetCode API returned an error";
    throw new Error(firstMessage);
  }

  const matchedUser = response.data?.data?.matchedUser;
  if (!matchedUser) {
    throw new Error("LeetCode user not found or profile is private");
  }

  return matchedUser;
};

export const mapDifficultyStats = (acSubmissionNum = []) => {
  const statMap = acSubmissionNum.reduce((acc, item) => {
    acc[item.difficulty] = item.count;
    return acc;
  }, {});

  return {
    totalSolved: statMap.All || 0,
    easySolved: statMap.Easy || 0,
    mediumSolved: statMap.Medium || 0,
    hardSolved: statMap.Hard || 0,
  };
};

export const parseSubmissionCalendar = (calendarJson) => {
  if (!calendarJson) {
    return [];
  }

  const parsed = JSON.parse(calendarJson);

  return Object.entries(parsed)
    .map(([unixTimestamp, count]) => ({
      date: new Date(Number(unixTimestamp) * 1000),
      problemsSolved: Number(count),
    }))
    .filter((entry) => !Number.isNaN(entry.problemsSolved))
    .sort((a, b) => a.date - b.date);
};
