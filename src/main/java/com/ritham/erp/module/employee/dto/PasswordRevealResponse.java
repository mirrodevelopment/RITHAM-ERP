package com.ritham.erp.module.employee.dto;

import lombok.Builder;
import lombok.Getter;

@Getter
@Builder
public class PasswordRevealResponse {
    private Long employeeId;
    private String employeeCode;
    private String fullName;
    private String username;
    private String currentPassword;
    private String previousPassword;
    private String oldPassword;
}
