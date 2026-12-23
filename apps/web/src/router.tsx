import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Layout } from "./components/Layout";
import { AttemptPage } from "./pages/Attempt";
import { BankPage } from "./pages/Bank";
import { ContentPage } from "./pages/Content";
import { ExamPage } from "./pages/Exam";
import { HistoryPage } from "./pages/History";
import { HomePage } from "./pages/Home";
import { MistakesPage } from "./pages/Mistakes";
import { OfflinePage } from "./pages/Offline";
import { ProgressPage } from "./pages/Progress";
import { SetupPage } from "./pages/Setup";
import { SyllabusPage } from "./pages/Syllabus";
import { NewExamPage } from "./pages/NewExam";
import { DocsPage } from "./pages/Docs";
import { PlanPage } from "./pages/Plan";
import { TopicPage } from "./pages/Topic";
import { TutorPage } from "./pages/Tutor";
import { LibraryPage } from "./pages/Library";
import { CardsPage } from "./pages/Cards";
import { IntelPage } from "./pages/Intel";
import { ChapterPyqsPage } from "./pages/ChapterPyqs";
import { ChapterGroupsPage } from "./pages/ChapterGroups";
import { PapersPage } from "./pages/Papers";
import { AiCheckPage } from "./pages/AiCheck";
import { SkillsPage } from "./pages/Skills";
import { NewsPage } from "./pages/News";
import { PaperAnswersPage } from "./pages/PaperAnswers";
import { FocusModePage } from "./pages/FocusMode";
import { QuickPage } from "./pages/Quick";

const root = createRootRoute({ component: Layout });
const r = <P extends string>(path: P, component: () => React.ReactNode) =>
  createRoute({ getParentRoute: () => root, path, component });

export const attemptRoute = createRoute({
  getParentRoute: () => root,
  path: "/attempt/$id",
  component: AttemptPage,
});
export const topicRoute = createRoute({
  getParentRoute: () => root,
  path: "/topic/$id",
  component: TopicPage,
});

export const chapterPyqRoute = createRoute({
  getParentRoute: () => root,
  path: "/intel/chapter/$id",
  component: ChapterPyqsPage,
});

export const paperRoute = createRoute({
  getParentRoute: () => root,
  path: "/papers/$id",
  component: PaperAnswersPage,
});

const routeTree = root.addChildren([
  r("/", HomePage),
  r("/intel/groups", ChapterGroupsPage),
  r("/setup", SetupPage),
  r("/exam", ExamPage),
  r("/syllabus", SyllabusPage),
  r("/bank", BankPage),
  topicRoute,
  attemptRoute,
  r("/mistakes", MistakesPage),
  r("/progress", ProgressPage),
  r("/offline", OfflinePage),
  r("/history", HistoryPage),
  r("/content", ContentPage),
  r("/exams/new", NewExamPage),
  r("/docs", DocsPage),
  r("/plan", PlanPage),
  r("/tutor", TutorPage),
  r("/library", LibraryPage),
  r("/cards", CardsPage),
  r("/intel", IntelPage),
  chapterPyqRoute,
  r("/papers", PapersPage),
  r("/check-ai", AiCheckPage),
  r("/skills", SkillsPage),
  r("/news", NewsPage),
  r("/focus", FocusModePage),
  r("/quick", QuickPage),
  paperRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
