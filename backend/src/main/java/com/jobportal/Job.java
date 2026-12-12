package com.jobportal;

import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document("jobs")
public class Job {
    @Id public String id;
    public String employerId;
    public String companyName;
    public String title;
    public String description;
    public List<String> skills;
    public String location;
    public Double salaryMin;
    public Double salaryMax;
    public String employmentType;
    public Instant createdAt;
}
