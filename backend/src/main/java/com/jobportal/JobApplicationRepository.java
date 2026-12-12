package com.jobportal;

import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface JobApplicationRepository extends MongoRepository<JobApplication, String> {
    List<JobApplication> findByCandidateIdOrderByAppliedAtDesc(String candidateId);
    List<JobApplication> findByJobIdInOrderByAppliedAtDesc(List<String> jobIds);
    boolean existsByJobIdAndCandidateId(String jobId, String candidateId);
}
