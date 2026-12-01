const list = document.querySelector("#research-contributors-list");
const updated = document.querySelector("#research-contributors-updated");
const empty = document.querySelector("#research-contributors-empty");

function add(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

async function loadContributors() {
  if (!list || !updated || !empty) return;
  try {
    const response = await fetch("/data/research-contributors.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const contributors = Array.isArray(data.contributors) ? data.contributors : [];
    updated.textContent = `${Number(data.acceptedReviewCount) || 0} merged source-status reviews · credit follows each GitHub pull-request author.`;
    list.replaceChildren();
    empty.hidden = contributors.length !== 0;
    contributors.forEach((contributor, index) => {
      const row = add(list, "li", "leaderboard-page-row");
      add(row, "span", "leaderboard-page-rank", String(index + 1));
      const identity = add(row, "div", "leaderboard-page-identity");
      const profile = add(identity, "a", "leaderboard-page-name", contributor.login);
      profile.href = contributor.profileUrl;
      const score = Number(contributor.acceptedReviews) || 0;
      add(row, "span", "leaderboard-page-score", `${score} ${score === 1 ? "review" : "reviews"}`);
    });
  } catch {
    updated.textContent = "";
    list.replaceChildren();
    empty.hidden = false;
    empty.textContent = "Couldn’t load the research contributor list. Try again in a moment.";
  }
}

loadContributors();
