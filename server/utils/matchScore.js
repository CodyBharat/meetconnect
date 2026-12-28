// Simple match score out of 100 between two users.
// Shared skills: 10 points each, maximum 50
// Shared interests: 10 points each, maximum 20
// Same experience: 20 points, one level apart: 10 points
// Has availability: 10 points

const levels = ["Fresher", "1-2 years", "3+ years"];

// Make a clean set of words, so "React" and " react " count only once
function cleanSet(list) {
  const set = new Set();
  if (!Array.isArray(list)) {
    return set;
  }
  for (const item of list) {
    if (typeof item === "string" && item.trim()) {
      set.add(item.trim().toLowerCase());
    }
  }
  return set;
}

function countShared(listA, listB) {
  const setA = cleanSet(listA);
  const setB = cleanSet(listB);
  let count = 0;
  for (const item of setA) {
    if (setB.has(item)) {
      count = count + 1;
    }
  }
  return count;
}

function calculateMatchScore(currentUser, peer) {
  const sharedSkills = countShared(currentUser.skills, peer.skills);
  const sharedInterests = countShared(
    currentUser.interests,
    peer.interests
  );

  let score = 0;
  score = score + Math.min(sharedSkills, 5) * 10;
  score = score + Math.min(sharedInterests, 2) * 10;

  const levelDiff = Math.abs(
    levels.indexOf(currentUser.experienceLevel) -
      levels.indexOf(peer.experienceLevel)
  );
  if (levelDiff === 0) {
    score = score + 20;
  } else if (levelDiff === 1) {
    score = score + 10;
  }

  if (peer.availability && peer.availability.length > 0) {
    score = score + 10;
  }

  return score;
}

module.exports = calculateMatchScore;
