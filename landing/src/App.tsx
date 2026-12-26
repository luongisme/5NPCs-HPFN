import { useState } from "react"
import { HAS_DASHBOARD, JOBS } from "./lib/data.ts"
import { Header } from "./sections/Header.tsx"
import { HeroSection } from "./sections/HeroSection.tsx"
import { ShowcaseSection } from "./sections/ShowcaseSection.tsx"
import { HowItWorksSection } from "./sections/HowItWorksSection.tsx"
import { ReplaySection } from "./sections/ReplaySection.tsx"
import { PuzzleSection } from "./sections/PuzzleSection.tsx"
import { ResultsSection } from "./sections/ResultsSection.tsx"
import { RunsSection } from "./sections/RunsSection.tsx"
import { BigRunSection } from "./sections/BigRunSection.tsx"
import { OrderCostSection } from "./sections/OrderCostSection.tsx"
import { FeaturesSection } from "./sections/FeaturesSection.tsx"
import { FaqSection } from "./sections/FaqSection.tsx"
import { TeamSection } from "./sections/TeamSection.tsx"
import { CtaSection } from "./sections/CtaSection.tsx"
import { FooterSection } from "./sections/FooterSection.tsx"

export default function App() {
  const [selectedJob, setSelectedJob] = useState(JOBS[0])

  return (
    <div className="min-h-screen flex flex-col bg-white text-ink">
      <a
        href="#noi-dung-chinh"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-navy-950 focus:text-white focus:rounded-[5px]"
      >
        Bỏ qua đến nội dung chính
      </a>
      <Header />
      <main id="noi-dung-chinh" className="flex-1">
        <HeroSection />
        <ShowcaseSection onSelectJob={setSelectedJob} />
        <HowItWorksSection />
        <ReplaySection />
        <PuzzleSection />
        <RunsSection />
        <ResultsSection selectedJob={selectedJob} onSelectJob={setSelectedJob} />
        <BigRunSection />
        <OrderCostSection />
        <FeaturesSection />
        <FaqSection />
        <TeamSection />
        {HAS_DASHBOARD ? <CtaSection /> : null}
      </main>
      <FooterSection />
    </div>
  )
}
