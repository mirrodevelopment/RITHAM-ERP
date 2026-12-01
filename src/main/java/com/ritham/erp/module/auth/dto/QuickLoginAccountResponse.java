package com.ritham.erp.module.auth.dto;

import lombok.Builder;
import lombok.Getter;

/**
 * Non-sensitive DB-backed Quick Login metadata exposed on the dev login screen.
 * Never carries passwords or hashes.
 */
@Getter
@Builder
public class QuickLoginAccountResponse {
    private Long employeeId;
    private String username;
    private String fullName;
    private String displayLabel;
    private String role;
    private String roleTone;
    private String initials;
}
