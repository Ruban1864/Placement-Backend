const USERNAME_REGEX = /^[A-Za-z0-9_-]{1,80}$/;

const normalizeInput = (input) => (input || "").trim();

export const extractLeetCodeUsername = (profileInput) => {
  const raw = normalizeInput(profileInput);
  if (!raw) return null;

  if (USERNAME_REGEX.test(raw)) {
    return raw.toLowerCase();
  }

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    if (!/leetcode\.com$/i.test(url.hostname.replace(/^www\./i, ""))) {
      return null;
    }

    const parts = url.pathname.split("/").filter(Boolean);
    if (!parts.length) return null;

    let username = null;
    if (parts[0].toLowerCase() === "u" && parts[1]) {
      username = parts[1];
    } else {
      username = parts[0];
    }

    if (!USERNAME_REGEX.test(username)) {
      return null;
    }

    return username.toLowerCase();
  } catch {
    return null;
  }
};

export const buildLeetCodeProfileUrl = (username) => `https://leetcode.com/u/${username}/`;
