import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { SalonWordmark } from "@/components/salon-wordmark";
import { salonPhotos } from "@/lib/salon-photos";
import { features, statement, workflow } from "./content";
import { LandingBrandStatus, LandingBrandTheme } from "./landing-brand";
import { LandingMotion } from "./landing-motion";
import "./landing.css";

function Hero() {
  const options = {
    alt: "Salon interior with burgundy styling chairs and arched mirrors",
    sizes: "96vw",
    loading: "eager",
    fetchPriority: "high",
  } as const;
  const {
    props: { alt, ...desktop },
  } = getImageProps({
    ...options,
    src: salonPhotos.heroDesktop,
    width: 1672,
    height: 941,
  });
  const { props: mobile } = getImageProps({
    ...options,
    src: salonPhotos.heroMobile,
    width: 1122,
    height: 1402,
  });

  return (
    <section
      className="hero frame"
      id="top"
      tabIndex={-1}
      aria-labelledby="hero-title"
    >
      <div className="hero-visual">
        <picture>
          <source
            media="(max-width: 767px)"
            sizes={mobile.sizes}
            srcSet={mobile.srcSet}
          />
          <img alt={alt} {...desktop} />
        </picture>
      </div>
      <nav className="nav" aria-label="Main navigation">
        <SalonWordmark href="#top" className="logo" />
        <div className="navlinks">
          <a href="#purpose">Our approach</a>
          <a href="#features">Workspace</a>
          <a href="#workflow">Daily workflow</a>
          <Link className="pill" href="/login" prefetch={false}>
            Staff access <b aria-hidden="true">↗</b>
          </Link>
        </div>
      </nav>
      <div className="hero-copy">
        <p className="eyebrow hero-eyebrow">
          A connected salon workspace &nbsp; / &nbsp; Concept preview
        </p>
        <h1 id="hero-title">
          <span className="line">
            <span>More room</span>
          </span>{" "}
          <span className="line">
            <span>for beauty.</span>
          </span>
        </h1>
        <div className="hero-bottom">
          <div>
            <p>
              Appointments, people and everyday operations. Thoughtfully brought
              together in one workspace for your salon.
            </p>
            <a className="pill" href="#purpose">
              Discover the experience <b aria-hidden="true">↓</b>
            </a>
          </div>
          <div className="hero-index">
            Designed around your day<span>01 — 04</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function Manifesto() {
  return (
    <section
      className="manifesto frame"
      id="purpose"
      aria-labelledby="statement"
    >
      <div className="petal-field" aria-hidden="true">
        <i className="petal" />
        <i className="petal" />
        <i className="petal" />
        <i className="petal" />
      </div>
      <div className="section-label eyebrow">
        <span>01 / Our approach</span>
        <span>Beauty in the details</span>
      </div>
      <h2 id="statement">
        {statement.split(" ").map((word, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span>{word}</span>
          </Fragment>
        ))}
      </h2>
      <div className="manifesto-bottom">
        <div className="detail">
          <Image
            src={salonPhotos.detail}
            alt="Carefully arranged salon tools and natural materials"
            fill
            sizes="(min-width: 1200px) 520px, (min-width: 768px) 44vw, 76vw"
          />
        </div>
        <p>
          From the first appointment to the end-of-day checkout, give your team
          a clear view of the work that matters.
        </p>
      </div>
    </section>
  );
}

function WorkspaceGallery() {
  return (
    <section
      className="gallery"
      id="features"
      aria-labelledby="workspace-title"
    >
      <div className="sticky-gallery">
        <div className="gallery-label">
          <span className="eyebrow">02 / The workspace</span>
          <div className="progress" aria-hidden="true">
            <i />
          </div>
          <span className="demo-note">
            Scroll to explore · Hover or focus panels
          </span>
        </div>
        <div className="rail">
          <article className="intro">
            <div className="eyebrow">A connected day</div>
            <h2 id="workspace-title">
              Every detail.
              <br />
              In its place.
            </h2>
            <p>Explore the planned tools behind a smoother salon experience.</p>
          </article>
          {features.map(({ title, eyebrow, description, photo }, index) => (
            <article className="feature" key={title} tabIndex={0}>
              <div className="photo" aria-hidden="true">
                <Image
                  src={photo}
                  alt=""
                  fill
                  sizes="(min-width: 768px) 41vw, 96vw"
                />
              </div>
              <span className="num" aria-hidden="true">
                0{index + 1}
              </span>
              <div>
                <div className="eyebrow">{eyebrow}</div>
                <h3>{title}</h3>
                <p>{description}</p>
                <div className="feature-tag">
                  Planned capability{" "}
                  <span className="arrow" aria-hidden="true">
                    ↗
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Workflow() {
  return (
    <section
      className="workflow"
      id="workflow"
      aria-labelledby="workflow-title"
    >
      <div className="workflow-sticky">
        <div className="workflow-picture">
          <Image
            src={salonPhotos.reception}
            alt="A warm salon reception area"
            fill
            sizes="96vw"
          />
        </div>
        <div className="workflow-title">
          <div className="eyebrow">03 / A day in flow</div>
          <h2 id="workflow-title">From opening to closing.</h2>
        </div>
        <div className="steps">
          {workflow.map(({ label, title, description }) => (
            <article className="step" key={title}>
              <span className="eyebrow">{label}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  return (
    <LandingMotion>
      <Suspense fallback={null}>
        <LandingBrandTheme />
      </Suspense>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <main id="main-content" tabIndex={-1}>
        <Hero />
        <Manifesto />
        <WorkspaceGallery />
        <Workflow />
        <section
          className="closing frame"
          id="access"
          aria-labelledby="access-title"
        >
          <div className="section-label eyebrow">
            <span>04 / Salon workspace</span>
            <span>Motion concept</span>
          </div>
          <h2 id="access-title">Make space for what matters.</h2>
          <div className="closing-footer">
            <div>
              <p>
                This page previews the planned Salon POS workspace. Staff can
                use the Staff access link to sign in with their salon account.
              </p>
              <Suspense fallback={null}>
                <LandingBrandStatus />
              </Suspense>
            </div>
            <button className="replay" type="button" hidden>
              Replay introduction ↑
            </button>
          </div>
        </section>
      </main>
    </LandingMotion>
  );
}
