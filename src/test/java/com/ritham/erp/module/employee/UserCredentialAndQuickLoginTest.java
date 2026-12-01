package com.ritham.erp.module.employee;

import com.ritham.erp.common.config.AppProperties;
import com.ritham.erp.common.constants.RoleConstants;
import com.ritham.erp.common.exception.AppException;
import com.ritham.erp.common.exception.ErrorCode;
import com.ritham.erp.module.auth.AuthService;
import com.ritham.erp.module.auth.LoginRateLimiter;
import com.ritham.erp.module.auth.dto.QuickLoginConfigResponse;
import com.ritham.erp.module.auth.dto.QuickLoginRequest;
import com.ritham.erp.module.auth.repository.RefreshTokenRepository;
import com.ritham.erp.module.employee.dto.PasswordRevealResponse;
import com.ritham.erp.module.employee.entity.Employee;
import com.ritham.erp.module.employee.entity.Role;
import com.ritham.erp.module.employee.entity.UserCredential;
import com.ritham.erp.module.employee.repository.EmployeeRepository;
import com.ritham.erp.module.employee.repository.UserCredentialRepository;
import com.ritham.erp.module.employee.service.UserCredentialService;
import com.ritham.erp.security.JwtService;
import com.ritham.erp.security.PasswordVaultService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.AuthenticationManager;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class UserCredentialAndQuickLoginTest {

    @Mock private UserCredentialRepository userCredentialRepository;

    private PasswordVaultService createVault() {
        AppProperties props = new AppProperties();
        props.getJwt().setSecret("Uml0aGFtRVJQU3VwZXJTZWNyZXRKV1RTaWduaW5nS2V5Rm9yUHJvZHVjdGlvblVzZTI1NmJpdA==");
        return new PasswordVaultService(props);
    }

    @Test
    @DisplayName("Changing a password shifts previous encrypted password to encryptedOldPassword and decrypts both")
    void recordPasswordChangeTracksCurrentAndPreviousPassword() {
        PasswordVaultService vault = createVault();
        UserCredentialService service = new UserCredentialService(userCredentialRepository, vault);

        Role recRole = Role.builder().id(4L).name(RoleConstants.RECEPTION).build();
        Employee reception = Employee.builder()
                .id(3L)
                .employeeCode("EMP-003")
                .fullName("Front Desk Reception")
                .mobileNumber("9000000003")
                .username("reception")
                .role(recRole)
                .isActive(true)
                .build();

        UserCredential stored = UserCredential.builder()
                .id(10L)
                .employee(reception)
                .username("reception")
                .displayLabel("Order Desk")
                .roleTone("reception")
                .isQuickLogin(true)
                .quickLoginOrder(2)
                .encryptedPassword(vault.encrypt("Reception@123"))
                .build();

        when(userCredentialRepository.findByEmployeeId(3L)).thenReturn(Optional.of(stored));
        when(userCredentialRepository.save(any(UserCredential.class))).thenAnswer(inv -> inv.getArgument(0));

        service.recordPasswordChange(reception, "FrontDesk@2026");

        PasswordRevealResponse reveal = service.buildRevealResponse(reception);
        assertEquals("FrontDesk@2026", reveal.getCurrentPassword());
        assertEquals("Reception@123", reveal.getPreviousPassword());
        assertEquals("FrontDesk@2026", reveal.getOldPassword());
    }

    @Test
    @DisplayName("Quick Login metadata endpoint returns disabled/empty when quickLogin.enabled is false (prod default)")
    void quickLoginConfigDisabledWhenPropertyFalse() {
        AppProperties props = new AppProperties();
        props.getQuickLogin().setEnabled(false);

        AuthService authService = new AuthService(
                mock(AuthenticationManager.class),
                mock(JwtService.class),
                mock(RefreshTokenRepository.class),
                mock(EmployeeRepository.class),
                props,
                new LoginRateLimiter(props)
        );
        authService.setUserCredentialService(new UserCredentialService(userCredentialRepository, createVault()));

        QuickLoginConfigResponse cfg = authService.getQuickLoginConfig();
        assertFalse(cfg.isEnabled());
        assertTrue(cfg.getAccounts().isEmpty());
        verifyNoInteractions(userCredentialRepository);

        QuickLoginRequest req = new QuickLoginRequest();
        req.setEmployeeId(1L);
        AppException ex = assertThrows(AppException.class, () -> authService.quickLogin(req, "127.0.0.1"));
        assertEquals(ErrorCode.OPERATION_NOT_ALLOWED, ex.getErrorCode());
    }

    @Test
    @DisplayName("Quick Login metadata returns DB-driven account labels without exposing any passwords when enabled")
    void quickLoginAccountsLoadedFromTableWithoutPasswords() {
        PasswordVaultService vault = createVault();
        UserCredentialService ucService = new UserCredentialService(userCredentialRepository, vault);

        Role recRole = Role.builder().id(4L).name(RoleConstants.RECEPTION).build();
        Employee reception = Employee.builder()
                .id(3L)
                .employeeCode("EMP-003")
                .fullName("Front Desk Reception")
                .mobileNumber("9000000003")
                .username("frontdesk_custom")
                .role(recRole)
                .isActive(true)
                .build();

        UserCredential uc = UserCredential.builder()
                .id(3L)
                .employee(reception)
                .username("frontdesk_custom")
                .displayLabel("Order Desk")
                .roleTone("reception")
                .isQuickLogin(true)
                .quickLoginOrder(2)
                .encryptedPassword(vault.encrypt("Secret@999"))
                .build();

        when(userCredentialRepository.findActiveQuickLoginAccounts()).thenReturn(List.of(uc));

        AppProperties props = new AppProperties();
        props.getQuickLogin().setEnabled(true);
        AuthService authService = new AuthService(
                mock(AuthenticationManager.class),
                mock(JwtService.class),
                mock(RefreshTokenRepository.class),
                mock(EmployeeRepository.class),
                props,
                new LoginRateLimiter(props)
        );
        authService.setUserCredentialService(ucService);

        QuickLoginConfigResponse cfg = authService.getQuickLoginConfig();
        assertTrue(cfg.isEnabled());
        assertEquals(1, cfg.getAccounts().size());
        assertEquals("frontdesk_custom", cfg.getAccounts().get(0).getUsername());
        assertEquals("Order Desk", cfg.getAccounts().get(0).getDisplayLabel());
        assertEquals("reception", cfg.getAccounts().get(0).getRoleTone());
    }
}
