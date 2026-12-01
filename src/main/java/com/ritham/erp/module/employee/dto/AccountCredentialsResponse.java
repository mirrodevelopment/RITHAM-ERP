package com.ritham.erp.module.employee.dto;

import com.ritham.erp.module.auth.dto.LoginResponse;
import lombok.Builder;
import lombok.Getter;

@Getter
@Builder
public class AccountCredentialsResponse {
    private EmployeeResponse employee;
    private LoginResponse session;
}
