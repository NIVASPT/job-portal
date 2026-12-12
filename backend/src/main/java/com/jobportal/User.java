package com.jobportal;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document("users")
public class User {
    @Id public String id;
    public String name;
    public String email;
    public String password;
    public String role;
    public String companyName;
    public String companyDescription;

    public User() {}

    public User(String name, String email, String password, String role, String companyName, String companyDescription) {
        this.name = name;
        this.email = email;
        this.password = password;
        this.role = role;
        this.companyName = companyName;
        this.companyDescription = companyDescription;
    }
}
