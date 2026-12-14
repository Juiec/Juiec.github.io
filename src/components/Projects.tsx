import { lazy, Suspense, useState } from "react"
import { useBreakpoint } from "../hooks/useBreakpoint"
import Eyebrow from "./Eyebrow"
import SectionHeading from "./SectionHeading"
import type { HoverSliderItem } from "./HoverSlider"

const HoverSlider = lazy(() => import("./HoverSlider"))

type Project = {
  title: string
  year: string
  desc: string
  tech: string[]
  tag: string
  image?: string
  gif?: string
  link?: string
}

const PROJECTS: Project[] = [
  {
    title: "Trust-Based Writing Toolkit",
    year: "2025–2027",
    desc: "Final-year project in Learning Design & Technology: a way for students to declare AI use in writing without turning honesty into a penalty — designed to support honesty, not punish it. In progress.",
    tech: ["AI Literacy", "Writing", "Education"],
    tag: "In progress · Final year",
  },
  {
    title: "Glowdening",
    year: "2026",
    desc: "An AI wellbeing companion built around overwhelm. As Co-Founder & CTO, I lead product and engineering. Current focus is prototyping long-term memory that retrieves context with SQL (PostgreSQL), without an embedding index, and keeping that memory private.",
    tech: ["SQL", "PostgreSQL", "Local LLM", "Supabase"],
    tag: "Product",
    image: "/cards/glowdeningAI.webp",
    link: "https://glowdening-ai.vercel.app/",
  },
  {
    title: "Figure Skating AI",
    year: "Academic",
    desc: "Academic research at CUHK on fairer technical scores in figure skating. Proposed an AI-assisted judging workflow that uses 3D pose estimation and anonymized skeletal representations, so technique can be reviewed without seeing who the skater is.",
    tech: ["Python", "VideoPose3D", "Pose Estimation"],
    tag: "Research",
    image: "/cards/figure_skating_jump.webp",
  },
  {
    title: "ISS Computer Vision",
    year: "2026",
    desc: "Computer vision for facility operations at ISS Facility Services: smoking and fall detection on NVIDIA Jetson. I trained and evaluated custom YOLO detectors, set up Jetson devices for on-device inference, and compared vendor solutions. Internal work, so there is no public demo.",
    tech: ["Python", "YOLO", "OpenCV", "NVIDIA Jetson"],
    tag: "Computer vision",
    image: "/cards/SmokingDetection.jpg",
  },
  {
    title: "VEX Robotics — CUHK",
    year: "2024–2025",
    desc: "Lead Programmer for CUHK's VEX Robotics Team, Sep 2024 – Sep 2025. Built autonomous and driver-controlled systems in C++ with PROS and LemLib, using PID control, Pure Pursuit, and sensor fusion. The team represented Hong Kong and placed 17th of 249 teams at the 2025 VEX Robotics World Championship.",
    tech: ["C++", "PROS", "LemLib", "PID", "Pure Pursuit"],
    tag: "Robotics",
    image: "/cards/VEXRobotics.webp",
    link: "https://www4.mae.cuhk.edu.hk/newsnawards/robot-skills-champion-at-the-2024-2025-vex-robotics-competition-asia-open-finals/",
  },
  {
    title: "Meridian",
    year: "2026",
    desc: "Personal engineering project: an agent UI for a local model. Next.js streams chat to LM Studio's OpenAI-compatible API, with tools, skills, bounded memory, and a Travel Agent map.",
    tech: ["Next.js", "LM Studio", "SQLite", "Leaflet"],
    tag: "Local agent",
    image: "/cards/meridian.webp",
    link: "https://github.com/Juiec/Meridian",
  },
]

const MOBILE_DEFAULT_COUNT = 3

function assetUrl(path?: string) {
  if (!path) return ""
  return `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`
}

const HOVER_ITEMS: HoverSliderItem[] = PROJECTS.map((project, index) => ({
  id: String(index + 1).padStart(2, "0"),
  title: project.title,
  year: project.year,
  tag: project.tag,
  desc: project.desc,
  tech: project.tech,
  img: assetUrl(project.image),
  href: project.link,
}))

function ProjectCaption({ project }: { project: Project }) {
  return (
    <>
      <div className="project-folio-meta">
        <span className="project-folio-tag">{project.tag}</span>
        <span className="project-folio-year">{project.year}</span>
      </div>
      <h3 className="font-display project-folio-title">
        {project.link ? (
          <a href={project.link} target="_blank" rel="noopener noreferrer">
            {project.title}
            <span className="project-folio-arrow" aria-hidden>
              ↗
            </span>
          </a>
        ) : (
          project.title
        )}
      </h3>
      <p className="project-folio-desc">{project.desc}</p>
      <div className="project-folio-tech">
        {project.tech.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
    </>
  )
}

function MobileProjects() {
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? PROJECTS : PROJECTS.slice(0, MOBILE_DEFAULT_COUNT)

  return (
    <section id="projects" className="section-container">
      <div className="project-folio-head">
        <div>
          <Eyebrow>Selected work</Eyebrow>
          <SectionHeading style={{ margin: 0 }}>Projects</SectionHeading>
        </div>
      </div>

      <div className="project-stack">
        {visible.map((project) => (
          <article key={project.title} className="project-stack-card">
            {project.image ? (
              <img src={assetUrl(project.image)} alt={project.title} />
            ) : null}
            <ProjectCaption project={project} />
          </article>
        ))}
        <button
          type="button"
          className="project-stack-toggle"
          onClick={() => setShowAll((open) => !open)}
        >
          {showAll ? "Show less ↑" : "All projects →"}
        </button>
      </div>
    </section>
  )
}

export default function Projects() {
  const { md: isMobile } = useBreakpoint()
  if (isMobile) return <MobileProjects />

  return (
    <section id="projects" className="section-container project-section">
      <div className="project-folio-head">
        <div>
          <Eyebrow>Selected work</Eyebrow>
          <SectionHeading style={{ margin: 0 }}>Projects</SectionHeading>
        </div>
        <p className="project-hint">Hover a row</p>
      </div>

      <Suspense fallback={<div className="project-hover-stage" />}>
        <HoverSlider items={HOVER_ITEMS} />
      </Suspense>
    </section>
  )
}
