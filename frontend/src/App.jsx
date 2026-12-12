import { useCallback, useEffect, useState } from "react";

const API = import.meta.env.VITE_API_URL || "http://localhost:8080/api";
const types = ["Full-time", "Part-time", "Contract", "Internship", "Remote"];

function App() {
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [user, setUser] = useState(JSON.parse(localStorage.getItem("user") || "null"));
  const [mode, setMode] = useState("login");
  const [message, setMessage] = useState("");
  const [jobs, setJobs] = useState([]);
  const [applications, setApplications] = useState([]);
  const [ownedJobs, setOwnedJobs] = useState([]);
  const [filters, setFilters] = useState({ skill: "", location: "", minSalary: "", employmentType: "" });
  const [editing, setEditing] = useState("");
  const [jobForm, setJobForm] = useState(emptyJob);
  const [companyForm, setCompanyForm] = useState({ companyName: "", companyDescription: "" });

  const request = useCallback(async (path, options = {}) => {
    const headers = { ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...options.headers };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${API}${path}`, { ...options, headers });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.detail || error.message || `Request failed (${response.status})`);
    }
    if (response.status === 204) return null;
    return response.headers.get("content-type")?.includes("application/json") ? response.json() : response;
  }, [token]);

  const loadJobs = useCallback(async () => {
    try {
      const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== ""));
      setJobs(await request(`/jobs?${query}`));
    } catch (error) { setMessage(error.message); }
  }, [filters, request]);

  const loadDashboard = useCallback(async () => {
    if (!user || !token) return;
    try {
      if (user.role === "CANDIDATE") {
        setApplications(await request("/candidate/applications"));
        await loadJobs();
      } else {
        const [currentJobs, currentApplications] = await Promise.all([
          request("/employer/jobs"), request("/employer/applications"),
        ]);
        setOwnedJobs(currentJobs);
        setApplications(currentApplications);
      }
    } catch (error) { setMessage(error.message); }
  }, [loadJobs, request, token, user]);

  useEffect(() => { if (!token) loadJobs(); }, [loadJobs, token]);
  useEffect(() => { loadDashboard(); }, [loadDashboard]);
  useEffect(() => {
    if (user?.role === "EMPLOYER") setCompanyForm({
      companyName: user.companyName || "", companyDescription: user.companyDescription || "",
    });
  }, [user]);

  function saveSession(data) {
    localStorage.setItem("token", data.token);
    localStorage.setItem("user", JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    setMessage("");
  }

  async function submitAuth(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      saveSession(await request(`/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST", body: JSON.stringify(data),
      }));
    } catch (error) { setMessage(error.message); }
  }

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken("");
    setUser(null);
    setApplications([]);
    setOwnedJobs([]);
    setMessage("");
  }

  async function saveJob(event) {
    event.preventDefault();
    const payload = {
      ...jobForm,
      skills: jobForm.skills.split(",").map((skill) => skill.trim()).filter(Boolean),
      salaryMin: jobForm.salaryMin ? Number(jobForm.salaryMin) : null,
      salaryMax: jobForm.salaryMax ? Number(jobForm.salaryMax) : null,
    };
    try {
      await request(editing ? `/jobs/${editing}` : "/jobs", {
        method: editing ? "PUT" : "POST", body: JSON.stringify(payload),
      });
      setEditing("");
      setJobForm(emptyJob());
      await loadDashboard();
      setMessage("Job listing saved.");
    } catch (error) { setMessage(error.message); }
  }

  async function editJob(job) {
    setEditing(job.id);
    setJobForm({ ...job, skills: (job.skills || []).join(", "), salaryMin: job.salaryMin || "", salaryMax: job.salaryMax || "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteJob(id) {
    if (!window.confirm("Delete this job listing?")) return;
    try { await request(`/jobs/${id}`, { method: "DELETE" }); await loadDashboard(); }
    catch (error) { setMessage(error.message); }
  }

  async function applyForJob(jobId, event) {
    const resume = event.currentTarget.elements.resume.files[0];
    if (!resume) { setMessage("Choose a resume before applying."); return; }
    const form = new FormData();
    form.append("resume", resume);
    try {
      await request(`/jobs/${jobId}/apply`, { method: "POST", body: form });
      setMessage("Application submitted.");
      await loadDashboard();
    } catch (error) { setMessage(error.message); }
  }

  async function updateStatus(applicationId, status) {
    try {
      await request(`/employer/applications/${applicationId}/status`, {
        method: "PATCH", body: JSON.stringify({ status }),
      });
      setApplications(await request("/employer/applications"));
    } catch (error) { setMessage(error.message); }
  }

  async function downloadResume(applicationId, filename) {
    try {
      const response = await request(`/employer/applications/${applicationId}/resume`);
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename || "resume";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) { setMessage(error.message); }
  }

  async function saveCompany(event) {
    event.preventDefault();
    try {
      const updated = await request("/employer/company", { method: "PUT", body: JSON.stringify(companyForm) });
      setUser(updated);
      localStorage.setItem("user", JSON.stringify(updated));
      setMessage("Company profile updated.");
      await loadDashboard();
    } catch (error) { setMessage(error.message); }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); window.scrollTo(0, 0); }}>
          <span className="brand-mark">w</span> workway
        </a>
        <nav>
          {user ? <>
            <span className="welcome">Hi, {user.name}</span>
            <span className="role-pill">{user.role === "EMPLOYER" ? "Employer" : "Candidate"}</span>
            <button className="button button-quiet" onClick={logout}>Sign out</button>
          </> : <button className="button button-primary" onClick={() => document.getElementById("auth")?.scrollIntoView({ behavior: "smooth" })}>Sign in</button>}
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>
            <h1>Find work that<br /><span>works for you.</span></h1>
            <p>Discover opportunities from teams building the future. Your next great role is closer than you think.</p>
            <a className="button button-primary hero-button" href="#opportunities">Explore open roles <span aria-hidden="true">→</span></a>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="art-sun" />
            <div className="art-card card-back"><i /><i /><i /></div>
            <div className="art-card card-front"><div className="art-avatar">✦</div><div className="art-line wide" /><div className="art-line" /><div className="art-tag" /></div>
            <span className="art-sparkle sparkle-one">✳</span><span className="art-sparkle sparkle-two">✦</span>
          </div>
        </section>

        {message && <div className="notice" role="status">{message}<button aria-label="Dismiss" onClick={() => setMessage("")}>×</button></div>}

        {!user && <section id="auth" className="auth-section">
          <div className="section-heading"><span className="eyebrow">GET STARTED</span><h2>Your career, your way.</h2><p>Create an account or pick up where you left off.</p></div>
          <form className="panel auth-panel" onSubmit={submitAuth}>
            <div className="segmented">
              <button type="button" className={mode === "login" ? "selected" : ""} onClick={() => setMode("login")}>Sign in</button>
              <button type="button" className={mode === "register" ? "selected" : ""} onClick={() => setMode("register")}>Create account</button>
            </div>
            {mode === "register" && <label>Full name<input name="name" required placeholder="Alex Morgan" /></label>}
            <label>Email address<input name="email" type="email" required placeholder="you@example.com" /></label>
            <label>Password<input name="password" type="password" minLength="8" required placeholder="At least 8 characters" /></label>
            {mode === "register" && <>
              <label>I am joining as<select name="role"><option value="CANDIDATE">Job seeker</option><option value="EMPLOYER">Employer</option></select></label>
              <label>Company name <span className="optional">(employers)</span><input name="companyName" placeholder="Your company" /></label>
              <label>Company description <span className="optional">(optional)</span><textarea name="companyDescription" rows="2" placeholder="What makes your team special?" /></label>
            </>}
            <button className="button button-primary full-button">{mode === "login" ? "Sign in" : "Create account"} <span aria-hidden="true">→</span></button>
          </form>
        </section>}

        {user?.role === "EMPLOYER" && <section className="dashboard-section">
          <div className="section-heading left-heading"><span className="eyebrow">EMPLOYER WORKSPACE</span><h2>Manage your team’s next hire.</h2></div>
          <div className="dashboard-grid">
            <form className="panel form-panel" onSubmit={saveCompany}>
              <h3>Company profile</h3><p className="muted">Share a little about your workplace.</p>
              <label>Company name<input required value={companyForm.companyName} onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })} /></label>
              <label>About the company<textarea rows="4" value={companyForm.companyDescription} onChange={(e) => setCompanyForm({ ...companyForm, companyDescription: e.target.value })} /></label>
              <button className="button button-secondary">Save profile</button>
            </form>
            <form className="panel form-panel" onSubmit={saveJob}>
              <h3>{editing ? "Edit job listing" : "Post a new role"}</h3><p className="muted">Reach candidates who are ready for what’s next.</p>
              <label>Job title<input required value={jobForm.title} onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })} placeholder="e.g. Product Designer" /></label>
              <div className="field-row">
                <label>Location<input required value={jobForm.location} onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })} placeholder="City or remote" /></label>
                <label>Employment type<select value={jobForm.employmentType} onChange={(e) => setJobForm({ ...jobForm, employmentType: e.target.value })}><option value="">Select type</option>{types.map((type) => <option key={type}>{type}</option>)}</select></label>
              </div>
              <div className="field-row">
                <label>Salary min<input type="number" min="0" value={jobForm.salaryMin} onChange={(e) => setJobForm({ ...jobForm, salaryMin: e.target.value })} placeholder="60000" /></label>
                <label>Salary max<input type="number" min="0" value={jobForm.salaryMax} onChange={(e) => setJobForm({ ...jobForm, salaryMax: e.target.value })} placeholder="90000" /></label>
              </div>
              <label>Skills <span className="optional">(comma separated)</span><input value={jobForm.skills} onChange={(e) => setJobForm({ ...jobForm, skills: e.target.value })} placeholder="React, UX, Figma" /></label>
              <label>Role description<textarea required rows="4" value={jobForm.description} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} placeholder="Describe the role and your ideal candidate..." /></label>
              <div className="button-row"><button className="button button-primary">{editing ? "Save changes" : "Publish job"} <span aria-hidden="true">→</span></button>{editing && <button type="button" className="button button-quiet" onClick={() => { setEditing(""); setJobForm(emptyJob()); }}>Cancel</button>}</div>
            </form>
          </div>
          <div className="list-heading"><h3>Your job listings</h3><span>{ownedJobs.length} open roles</span></div>
          {ownedJobs.length ? <div className="job-grid">{ownedJobs.map((job) => <JobCard key={job.id} job={job}><button className="text-button" onClick={() => editJob(job)}>Edit</button><button className="text-button danger" onClick={() => deleteJob(job.id)}>Delete</button></JobCard>)}</div> : <EmptyState text="Your posted roles will show up here." />}
          <div className="list-heading"><h3>Applications to review</h3><span>{applications.length} candidates</span></div>
          {applications.length ? <div className="application-list">{applications.map((application) => <article className="panel application-card" key={application.id}>
            <div className="applicant-avatar">{application.candidateName?.charAt(0)?.toUpperCase()}</div>
            <div className="application-info"><h4>{application.candidateName}</h4><p>{application.candidateEmail} · {application.jobTitle}</p><small>Applied {new Date(application.appliedAt).toLocaleDateString()}</small></div>
            <button className="button button-quiet" onClick={() => downloadResume(application.id, application.resumeFilename)}>Resume ↓</button>
            <select aria-label={`Status for ${application.candidateName}`} value={application.status} onChange={(e) => updateStatus(application.id, e.target.value)}>{["SUBMITTED", "REVIEWING", "SHORTLISTED", "REJECTED", "HIRED"].map((status) => <option key={status}>{status}</option>)}</select>
          </article>)}</div> : <EmptyState text="Candidate applications will appear here." />}
        </section>}

        {user?.role === "CANDIDATE" && <section className="dashboard-section compact-dashboard">
          <div className="section-heading left-heading"><span className="eyebrow">YOUR JOB SEARCH</span><h2>Keep your momentum going.</h2></div>
          <div className="list-heading"><h3>Your applications</h3><span>{applications.length} submitted</span></div>
          {applications.length ? <div className="application-list">{applications.map((application) => <article className="panel application-card" key={application.id}>
            <div className="application-info"><h4>{application.jobTitle}</h4><p>{application.companyName}</p><small>Applied {new Date(application.appliedAt).toLocaleDateString()}</small></div>
            <span className={`status-pill status-${application.status.toLowerCase()}`}>{application.status}</span>
          </article>)}</div> : <EmptyState text="You haven’t applied to any roles yet. Explore the listings below." />}
        </section>}

        <section className="jobs-section" id="opportunities">
          <div className="section-heading left-heading"><span className="eyebrow">FIND YOUR FIT</span><h2>Open opportunities</h2><p>Thoughtful teams are looking for people like you.</p></div>
          <form className="filter-bar" onSubmit={(event) => { event.preventDefault(); loadJobs(); }}>
            <label><span>Skill or keyword</span><input placeholder="e.g. Product design" value={filters.skill} onChange={(e) => setFilters({ ...filters, skill: e.target.value })} /></label>
            <label><span>Location</span><input placeholder="City or remote" value={filters.location} onChange={(e) => setFilters({ ...filters, location: e.target.value })} /></label>
            <label><span>Minimum salary</span><input type="number" min="0" placeholder="Any" value={filters.minSalary} onChange={(e) => setFilters({ ...filters, minSalary: e.target.value })} /></label>
            <label><span>Employment type</span><select value={filters.employmentType} onChange={(e) => setFilters({ ...filters, employmentType: e.target.value })}><option value="">All types</option>{types.map((type) => <option key={type}>{type}</option>)}</select></label>
            <button className="button button-primary search-button">Search</button>
          </form>
          {jobs.length ? <div className="job-grid">{jobs.map((job) => <JobCard key={job.id} job={job}>
            {user?.role === "CANDIDATE" && <form className="apply-form" onSubmit={(event) => { event.preventDefault(); applyForJob(job.id, event); }}>
              <label className="upload-label">Attach resume <input name="resume" type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required /></label>
              <button className="button button-primary">Apply <span aria-hidden="true">→</span></button>
            </form>}
            {!user && <button className="text-button" onClick={() => document.getElementById("auth")?.scrollIntoView({ behavior: "smooth" })}>Sign in to apply →</button>}
          </JobCard>)}</div> : <EmptyState text="No matching roles yet. Try adjusting your search filters." />}
        </section>
      </main>
      <footer><a className="brand" href="#"> <span className="brand-mark">w</span> workway</a><span>Good work starts with a good match.</span></footer>
    </div>
  );
}

function emptyJob() {
  return { title: "", description: "", skills: "", location: "", salaryMin: "", salaryMax: "", employmentType: "" };
}

function JobCard({ job, children }) {
  return <article className="panel job-card">
    <div className="job-card-top"><div className="company-icon">{job.companyName?.charAt(0)?.toUpperCase() || "W"}</div><span className="job-type">{job.employmentType}</span></div>
    <h3>{job.title}</h3><p className="company-name">{job.companyName}</p>
    <p className="job-description">{job.description}</p>
    <div className="job-meta"><span>⌖ {job.location}</span><span>{job.salaryMin || job.salaryMax ? `$${Number(job.salaryMin || 0).toLocaleString()} – $${Number(job.salaryMax || job.salaryMin).toLocaleString()}` : "Salary not listed"}</span></div>
    <div className="skill-list">{job.skills?.map((skill) => <span key={skill}>{skill}</span>)}</div>
    {children && <div className="job-actions">{children}</div>}
  </article>;
}

function EmptyState({ text }) {
  return <div className="empty-state"><span>✦</span><p>{text}</p></div>;
}

export default App;
