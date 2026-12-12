package com.jobportal;

import java.util.List;
import org.springframework.data.mongodb.repository.MongoRepository;

public interface JobRepository extends MongoRepository<Job, String> {
    List<Job> findByEmployerIdOrderByCreatedAtDesc(String employerId);
}
