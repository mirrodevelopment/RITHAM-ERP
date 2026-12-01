package com.ritham.erp.module.auth.dto;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
public class QuickLoginRequest {
    private Long employeeId;
    private String username;
}
