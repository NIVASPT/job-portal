package com.jobportal;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class PortalController {
    private final UserRepository users;
    private final JobRepository jobs;
    private final JobApplicationRepository applications;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public PortalController(UserRepository users, JobRepository jobs, JobApplicationRepository applications,
                            PasswordEncoder passwordEncoder, JwtService jwtService) {
        this.users = users;
        this.jobs = jobs;
        this.applications = applications;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @PostMapping("/auth/register")
    public ResponseEntity<?> register(@RequestBody RegisterRequest request) {
        if (request.name() == null || request.name().isBlank() || request.email() == null || request.email().isBlank()
                || request.password() == null || request.password().length() < 8 || request.role() == null
                || !Set.of("CANDIDATE", "EMPLOYER").contains(request.role())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide name, email, password (8+ characters), and a valid role");
        }
        if (users.existsByEmail(request.email().trim().toLowerCase())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An account with this email already exists");
        }
        if ("EMPLOYER".equals(request.role()) && (request.companyName() == null || request.companyName().isBlank())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Company name is required for employer accounts");
        }
        User user = users.save(new User(request.name().trim(), request.email().trim().toLowerCase(),
                passwordEncoder.encode(request.password()), request.role(),
                request.companyName(), request.companyDescription()));
        return ResponseEntity.status(HttpStatus.CREATED).body(authResponse(user));
    }

    @PostMapping("/auth/login")
    public Map<String, Object> login(@RequestBody LoginRequest request) {
        if (request.email() == null || request.password() == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid email or password");
        }
        User user = users.findByEmail(request.email().trim().toLowerCase())
                .filter(account -> passwordEncoder.matches(request.password(), account.password))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid email or password"));
        return authResponse(user);
    }

    @GetMapping("/auth/me")
    public Map<String, Object> me(Authentication auth) { return publicUser(currentUser(auth)); }

    @PutMapping("/employer/company")
    public Map<String, Object> updateCompany(Authentication auth, @RequestBody CompanyRequest request) {
        User user = requireRole(auth, "EMPLOYER");
        if (request.companyName() == null || request.companyName().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Company name is required");
        }
        user.companyName = request.companyName().trim();
        user.companyDescription = request.companyDescription();
        users.save(user);
        jobs.findByEmployerIdOrderByCreatedAtDesc(user.id).forEach(job -> {
            job.companyName = user.companyName;
            jobs.save(job);
        });
        return publicUser(user);
    }

    @GetMapping("/jobs")
    public List<Job> searchJobs(@RequestParam(required = false) String skill,
                                @RequestParam(required = false) String location,
                                @RequestParam(required = false) Double minSalary,
                                @RequestParam(required = false) String employmentType) {
        return jobs.findAll().stream()
                .filter(job -> skill == null || skill.isBlank() || (job.skills != null && job.skills.stream().anyMatch(s -> s.toLowerCase().contains(skill.toLowerCase()))))
                .filter(job -> location == null || location.isBlank() || (job.location != null && job.location.toLowerCase().contains(location.toLowerCase())))
                .filter(job -> minSalary == null || (job.salaryMax != null && job.salaryMax >= minSalary))
                .filter(job -> employmentType == null || employmentType.isBlank() || employmentType.equalsIgnoreCase(job.employmentType))
                .sorted((a, b) -> b.createdAt.compareTo(a.createdAt))
                .toList();
    }

    @PostMapping("/jobs")
    public Job createJob(Authentication auth, @RequestBody JobRequest request) {
        User employer = requireRole(auth, "EMPLOYER");
        Job job = fromRequest(request);
        job.employerId = employer.id;
        job.companyName = employer.companyName;
        job.createdAt = Instant.now();
        return jobs.save(job);
    }

    @PutMapping("/jobs/{id}")
    public Job editJob(Authentication auth, @PathVariable String id, @RequestBody JobRequest request) {
        User employer = requireRole(auth, "EMPLOYER");
        Job job = jobs.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        if (!employer.id.equals(job.employerId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot edit this job");
        Job updated = fromRequest(request);
        updated.id = job.id;
        updated.employerId = employer.id;
        updated.companyName = employer.companyName;
        updated.createdAt = job.createdAt;
        return jobs.save(updated);
    }

    @DeleteMapping("/jobs/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteJob(Authentication auth, @PathVariable String id) {
        User employer = requireRole(auth, "EMPLOYER");
        Job job = jobs.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        if (!employer.id.equals(job.employerId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot delete this job");
        jobs.delete(job);
    }

    @PostMapping(value = "/jobs/{id}/apply", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public JobApplication apply(Authentication auth, @PathVariable String id, @RequestPart("resume") MultipartFile resume) throws IOException {
        User candidate = requireRole(auth, "CANDIDATE");
        jobs.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        if (resume.isEmpty() || resume.getSize() > 5 * 1024 * 1024) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Upload a non-empty resume no larger than 5 MB");
        }
        String contentType = resume.getContentType();
        if (contentType == null || !List.of("application/pdf", "application/msword",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document").contains(contentType)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Resume must be a PDF or Word document");
        }
        if (applications.existsByJobIdAndCandidateId(id, candidate.id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "You have already applied for this job");
        }
        JobApplication application = new JobApplication();
        application.jobId = id;
        application.candidateId = candidate.id;
        application.candidateName = candidate.name;
        application.candidateEmail = candidate.email;
        application.status = "SUBMITTED";
        application.resumeFilename = resume.getOriginalFilename();
        application.resumeContentType = contentType;
        application.resumeData = resume.getBytes();
        application.appliedAt = Instant.now();
        return applications.save(application);
    }

    @GetMapping("/candidate/applications")
    public List<ApplicationView> candidateApplications(Authentication auth) {
        User candidate = requireRole(auth, "CANDIDATE");
        return applications.findByCandidateIdOrderByAppliedAtDesc(candidate.id).stream()
                .map(this::applicationView).toList();
    }

    @GetMapping("/employer/jobs")
    public List<Job> employerJobs(Authentication auth) {
        User employer = requireRole(auth, "EMPLOYER");
        return jobs.findByEmployerIdOrderByCreatedAtDesc(employer.id);
    }

    @GetMapping("/employer/applications")
    public List<ApplicationView> employerApplications(Authentication auth) {
        User employer = requireRole(auth, "EMPLOYER");
        List<String> jobIds = jobs.findByEmployerIdOrderByCreatedAtDesc(employer.id).stream().map(job -> job.id).toList();
        if (jobIds.isEmpty()) return List.of();
        return applications.findByJobIdInOrderByAppliedAtDesc(jobIds).stream().map(this::applicationView).toList();
    }

    @PatchMapping("/employer/applications/{id}/status")
    public ApplicationView updateStatus(Authentication auth, @PathVariable String id, @RequestBody StatusRequest request) {
        User employer = requireRole(auth, "EMPLOYER");
        if (request.status() == null || !Set.of("REVIEWING", "SHORTLISTED", "REJECTED", "HIRED").contains(request.status())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid application status");
        }
        JobApplication application = applications.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Application not found"));
        Job job = jobs.findById(application.jobId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        if (!employer.id.equals(job.employerId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot review this application");
        application.status = request.status();
        return applicationView(applications.save(application));
    }

    @GetMapping("/employer/applications/{id}/resume")
    public ResponseEntity<byte[]> downloadResume(Authentication auth, @PathVariable String id) {
        User employer = requireRole(auth, "EMPLOYER");
        JobApplication application = applications.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Application not found"));
        Job job = jobs.findById(application.jobId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Job not found"));
        if (!employer.id.equals(job.employerId)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You cannot access this resume");
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(application.resumeContentType))
                .header("Content-Disposition", "attachment; filename=\"" + safeFilename(application.resumeFilename) + "\"")
                .body(application.resumeData);
    }

    private Job fromRequest(JobRequest request) {
        if (request.title() == null || request.title().isBlank() || request.description() == null
                || request.location() == null || request.employmentType() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Title, description, location, and employment type are required");
        }
        Job job = new Job();
        job.title = request.title().trim();
        job.description = request.description().trim();
        job.skills = request.skills() == null ? List.of() : request.skills();
        job.location = request.location().trim();
        job.salaryMin = request.salaryMin();
        job.salaryMax = request.salaryMax();
        job.employmentType = request.employmentType();
        return job;
    }

    private User currentUser(Authentication auth) {
        return users.findByEmail(auth.getName())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Account not found"));
    }

    private User requireRole(Authentication auth, String role) {
        User user = currentUser(auth);
        if (!role.equals(user.role)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This action is not available for your account");
        return user;
    }

    private Map<String, Object> authResponse(User user) {
        return Map.of("token", jwtService.createToken(user), "user", publicUser(user));
    }

    private Map<String, Object> publicUser(User user) {
        return Map.of("id", user.id, "name", user.name, "email", user.email, "role", user.role,
                "companyName", user.companyName == null ? "" : user.companyName,
                "companyDescription", user.companyDescription == null ? "" : user.companyDescription);
    }

    private ApplicationView applicationView(JobApplication application) {
        Job job = jobs.findById(application.jobId).orElse(null);
        return new ApplicationView(application.id, application.jobId, job == null ? "Unavailable job" : job.title,
                job == null ? "" : job.companyName, application.candidateName, application.candidateEmail,
                application.status, application.resumeFilename, application.appliedAt);
    }

    private String safeFilename(String filename) {
        return filename == null ? "resume" : filename.replaceAll("[^A-Za-z0-9._-]", "_");
    }

    public record RegisterRequest(String name, String email, String password, String role,
                                  String companyName, String companyDescription) {}
    public record LoginRequest(String email, String password) {}
    public record CompanyRequest(String companyName, String companyDescription) {}
    public record JobRequest(String title, String description, List<String> skills, String location,
                             Double salaryMin, Double salaryMax, String employmentType) {}
    public record StatusRequest(String status) {}
    public record ApplicationView(String id, String jobId, String jobTitle, String companyName,
                                  String candidateName, String candidateEmail, String status,
                                  String resumeFilename, Instant appliedAt) {}
}
