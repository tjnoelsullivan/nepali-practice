import { DuoCard, useDuo } from "../components/DuoCard";
import { GoalRing } from "../components/GoalRing";
import { InstallHint } from "../components/InstallHint";
import { OnTrack } from "../components/OnTrack";
import { WeekGoal } from "../components/WeekGoal";
import { currentStreak, dayKey, goalProgressMs, weekProgressMs } from "../core/activity";
import { usePrefs } from "../core/prefs";
import { isDue } from "../core/schedule";
import { useDays } from "../core/tracker";
import { lastBackup } from "../backup";
import type { Deck } from "../hooks/useDeck";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function Home({ deck, onStart }: { deck: Deck; onStart: () => void }) {
  const now = new Date();
  const due = [...deck.cards.values()].filter((c) => isDue(c, now)).length;
  const { days } = useDays();
  const { goalMinutes: goal, weekGoalHours } = usePrefs();
  const { duo, stale } = useDuo();
  const today = days.get(dayKey(now));
  const streak = currentStreak(days, now, goal * 60_000);
  const minutesToday = Math.floor(goalProgressMs(today) / 60_000);
  const listenToday = Math.floor((today?.listenMs ?? 0) / 60_000);
  const lessonDay = !!today?.lesson;
  const goalMet = minutesToday >= goal || lessonDay;
  const left = goal - minutesToday;
  const backedUp = lastBackup();
  const backupDays = backedUp
    ? Math.floor((now.getTime() - backedUp.getTime()) / 86_400_000)
    : null;
  const practicedDays = [...days.values()].filter((d) => d.answers > 0).length;
  const nudgeBackup =
    practicedDays >= 3 && (backupDays === null || backupDays >= 7);

  return (
    <>
      <header className="hero">
        <p className="eyebrow">{greeting()}</p>
        <h1>
          Namaste, <span className="accent">TJ</span>
        </h1>
        <p className="sub">Ready for a few sentences with the family?</p>
      </header>

      <InstallHint />

      <section className="stat-row">
        <div className={"card stat" + (goalMet ? " lit" : "")}>
          <div className="flame" aria-hidden="true">
            <svg viewBox="0 0 24 32">
              <path d="M12 1c1 6 9 9 9 18a9 9 0 0 1-18 0c0-5 3-7 4-11 1 3 2 4 3 4 0-4 1-8 2-11z" />
            </svg>
          </div>
          <div>
            <div className="big">{streak}</div>
            <div className="label">day streak</div>
          </div>
        </div>
        <div className={"card stat" + (goalMet ? " goal-met" : "")}>
          <GoalRing value={minutesToday} goal={goal} />
          <div>
            <div className="big">
              {minutesToday}
              <small>/{goal}</small>
            </div>
            <div className="label">
              {listenToday > 0
                ? `min today · ${listenToday} listening`
                : "active min today"}
            </div>
          </div>
        </div>
      </section>

      <button className="cta" onClick={onStart}>
        <span>{due > 0 ? `Practice · ${due} due` : "Start practice"}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>

      <WeekGoal myMs={weekProgressMs(days, now)} goalHours={weekGoalHours} duo={duo} now={now} />

      <OnTrack deck={deck} />

      <DuoCard duo={duo} stale={stale} />

      <section className="card">
        <h2>Today</h2>
        <ul className="focus-list">
          <li>
            <span className="dot" style={{ background: "var(--flag-red)" }} />
            {due} words and patterns due for review
          </li>
          <li>
            <span className="dot" style={{ background: "var(--flag-blue)" }} />
            {deck.reviewsToday} reviews done today
          </li>
          <li>
            <span className="dot" style={{ background: "var(--flag-green)" }} />
            {deck.sentences.length} sentences in your deck
          </li>
        </ul>
        <p className="muted small">
          {lessonDay && minutesToday < goal
            ? "Lesson day: importing your new lesson counts toward your streak today."
            : goalMet
              ? "Daily goal met. Nice work!"
              : streak > 0
                ? `${left} more active ${left === 1 ? "minute" : "minutes"} today to keep your ${streak}-day streak.`
                : `Reach your ${goal}-minute goal today to start a streak.`}
        </p>
        {nudgeBackup && (
          <p className="muted small">
            {backupDays === null
              ? "No backup yet."
              : `Last backup ${backupDays} days ago.`}{" "}
            Your progress lives only on this phone, so save a backup in Library.
          </p>
        )}
      </section>
    </>
  );
}
