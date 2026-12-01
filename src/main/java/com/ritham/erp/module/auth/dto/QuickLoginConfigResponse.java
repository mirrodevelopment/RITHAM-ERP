package com.ritham.erp.module.auth.dto;

import lombok.Builder;
import lombok.Getter;

import java.util.List;

@Getter
@Builder
public class QuickLoginConfigResponse {
    private boolean enabled;
    private List<QuickLoginAccountResponse> accounts;
}
