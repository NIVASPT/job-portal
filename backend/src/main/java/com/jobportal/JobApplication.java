package com.jobportal;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document("applications")
public class JobApplication {
    @Id public String id;
    public String jobId;
    public String candidateId;
    public String candidateName;
    public String candidateEmail;
    public String status;
    public String resumeFilename;
    public String resumeContentType;
    public byte[] resumeData;
    public Instant appliedAt;
}
