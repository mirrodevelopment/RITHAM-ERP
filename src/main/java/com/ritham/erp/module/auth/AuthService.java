package com.ritham.erp.module.auth;

import com.ritham.erp.common.config.AppProperties;
import com.ritham.erp.common.constants.AppConstants;
import com.ritham.erp.common.constants.RoleConstants;
import com.ritham.erp.common.exception.AppException;
import com.ritham.erp.common.exception.ErrorCode;
import com.ritham.erp.module.auth.dto.LoginRequest;
import com.ritham.erp.module.auth.dto.LoginResponse;
import com.ritham.erp.module.auth.dto.RefreshTokenRequest;
import com.ritham.erp.module.auth.entity.RefreshToken;
import com.ritham.erp.module.auth.repository.RefreshTokenRepository;
import com.ritham.erp.module.employee.entity.Employee;
import com.ritham.erp.module.employee.repository.EmployeeRepository;
import com.ritham.erp.security.CustomUserDetails;
import com.ritham.erp.security.JwtService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

/**
 * Business logic for authentication operations.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AuthService {

    private final AuthenticationManager    authenticationManager;
    private final JwtService               jwtService;
    private final RefreshTokenRepository   refreshTokenRepository;
    private final EmployeeRepository       employeeRepository;
    private final AppProperties            appProperties;
    private final LoginRateLimiter         loginRateLimiter;

    private com.ritham.erp.security.PasswordVaultService passwordVaultService;
    private com.ritham.erp.module.employee.service.UserCredentialService userCredentialService;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setPasswordVaultService(com.ritham.erp.security.PasswordVaultService passwordVaultService) {
        this.passwordVaultService = passwordVaultService;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setUserCredentialService(com.ritham.erp.module.employee.service.UserCredentialService userCredentialService) {
        this.userCredentialService = userCredentialService;
    }

    // ── Login ─────────────────────────────────────────────────────────────────

    @Transactional
    public LoginResponse login(LoginRequest request) {
        return login(request, AppConstants.DEFAULT_CLIENT_IP);
    }

    /**
     * Returns DB-backed Quick Login metadata when explicitly enabled (local dev only).
     * Returns disabled/empty in production environments and never includes passwords.
     */
    @Transactional(readOnly = true)
    public com.ritham.erp.module.auth.dto.QuickLoginConfigResponse getQuickLoginConfig() {
        boolean enabled = appProperties != null
                && appProperties.getQuickLogin() != null
                && appProperties.getQuickLogin().isEnabled();
        if (!enabled || userCredentialService == null) {
            return com.ritham.erp.module.auth.dto.QuickLoginConfigResponse.builder()
                    .enabled(false)
                    .accounts(java.util.List.of())
                    .build();
        }
        return com.ritham.erp.module.auth.dto.QuickLoginConfigResponse.builder()
                .enabled(true)
                .accounts(userCredentialService.getActiveQuickLoginAccounts())
                .build();
    }

    /**
     * Authenticates a DB-configured quick-login account when Quick Login is enabled (dev only).
     */
    @Transactional
    public LoginResponse quickLogin(com.ritham.erp.module.auth.dto.QuickLoginRequest request, String clientIp) {
        boolean enabled = appProperties != null
                && appProperties.getQuickLogin() != null
                && appProperties.getQuickLogin().isEnabled();
        if (!enabled || userCredentialService == null) {
            throw new AppException(ErrorCode.OPERATION_NOT_ALLOWED, "Quick login is disabled in this environment");
        }
        if (request == null || (request.getEmployeeId() == null && (request.getUsername() == null || request.getUsername().isBlank()))) {
            throw new AppException(ErrorCode.VALIDATION_FAILED, "Quick login account identifier is required");
        }

        com.ritham.erp.module.employee.entity.UserCredential uc = userCredentialService
                .findQuickLoginTarget(request.getEmployeeId(), request.getUsername())
                .orElseThrow(() -> new AppException(ErrorCode.ACCESS_DENIED, "Account is not enabled for quick login"));

        String storedPlainPassword = userCredentialService.decryptPassword(uc);
        if (storedPlainPassword == null || storedPlainPassword.isBlank()) {
            throw new AppException(ErrorCode.INVALID_CREDENTIALS);
        }

        Employee emp = uc.getEmployee();
        String loginIdentifier = (emp.getUsername() != null && !emp.getUsername().isBlank())
                ? emp.getUsername()
                : emp.getMobileNumber();

        LoginRequest authReq = new LoginRequest();
        authReq.setUsername(loginIdentifier);
        authReq.setPassword(storedPlainPassword);
        return login(authReq, clientIp);
    }

    @Transactional
    public LoginResponse login(LoginRequest request, String clientIp) {
        // Enforce rate limiting before performing authentication checks
        loginRateLimiter.checkRateLimit(clientIp, request.getUsername());

        Authentication authentication;
        try {
            authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(
                            request.getUsername(),
                            request.getPassword()
                    )
            );
        } catch (DisabledException e) {
            throw new AppException(ErrorCode.ACCOUNT_DISABLED);
        } catch (org.springframework.security.core.AuthenticationException e) {
            loginRateLimiter.recordFailedAttempt(clientIp, request.getUsername());
            throw new AppException(ErrorCode.INVALID_CREDENTIALS);
        }

        // Clear failed attempt tracking on successful login
        loginRateLimiter.recordSuccessfulLogin(clientIp, request.getUsername());

        CustomUserDetails userDetails = (CustomUserDetails) authentication.getPrincipal();
        Employee employee = userDetails.getEmployee();

        if (userCredentialService != null) {
            userCredentialService.captureOnVerifiedLogin(employee, request.getPassword());
        } else if (passwordVaultService != null
                && (employee.getEncryptedPassword() == null || employee.getEncryptedPassword().isBlank())
                && request.getPassword() != null && !request.getPassword().isBlank()) {
            employee.setEncryptedPassword(passwordVaultService.encrypt(request.getPassword()));
            employeeRepository.save(employee);
        }

        String userIdentifier = employee.getUsername() != null ? employee.getUsername() : employee.getMobileNumber();

        String accessToken  = jwtService.generateAccessToken(userDetails);
        String refreshToken = jwtService.generateRefreshToken(userIdentifier);

        // Persist refresh token
        saveRefreshToken(employee, refreshToken);

        log.info("Employee '{}' ({}) logged in successfully", employee.getFullName(), userIdentifier);

        return buildLoginResponse(employee, accessToken, refreshToken);
    }

    // ── Refresh ───────────────────────────────────────────────────────────────

    @Transactional
    public LoginResponse refresh(RefreshTokenRequest request) {
        String rawToken = request.getRefreshToken();

        RefreshToken storedToken = refreshTokenRepository.findByToken(rawToken)
                .orElseThrow(() -> new AppException(ErrorCode.TOKEN_INVALID));

        if (!storedToken.isValid()) {
            throw new AppException(ErrorCode.TOKEN_EXPIRED);
        }

        Employee employee = storedToken.getEmployee();
        if (!Boolean.TRUE.equals(employee.getIsActive())) {
            throw new AppException(ErrorCode.ACCOUNT_DISABLED);
        }

        // Rotate: revoke old token, issue new pair
        storedToken.setIsRevoked(true);
        refreshTokenRepository.save(storedToken);

        CustomUserDetails ud = new CustomUserDetails(employee);
        String userIdentifier = employee.getUsername() != null ? employee.getUsername() : employee.getMobileNumber();

        String newAccessToken  = jwtService.generateAccessToken(ud);
        String newRefreshToken = jwtService.generateRefreshToken(userIdentifier);

        saveRefreshToken(employee, newRefreshToken);

        log.info("Tokens refreshed for employee '{}' ({})", employee.getFullName(), userIdentifier);

        return buildLoginResponse(employee, newAccessToken, newRefreshToken);
    }

    // ── Logout ────────────────────────────────────────────────────────────────

    @Transactional
    public void logout(Long employeeId) {
        refreshTokenRepository.revokeAllByEmployeeId(employeeId);
        log.info("Employee id={} logged out — all refresh tokens revoked", employeeId);
    }

    /**
     * Revokes stale refresh tokens after username/password changes and, when an admin
     * updates their own account, issues a fresh session so the active UI token remains valid.
     */
    @Transactional
    public LoginResponse refreshSessionAfterCredentialChange(Long employeeId, boolean issueNewSession) {
        refreshTokenRepository.revokeAllByEmployeeId(employeeId);
        if (!issueNewSession) {
            return null;
        }

        Employee employee = getCurrentEmployee(employeeId);
        CustomUserDetails userDetails = new CustomUserDetails(employee);
        String userIdentifier = employee.getUsername() != null ? employee.getUsername() : employee.getMobileNumber();

        String accessToken = jwtService.generateAccessToken(userDetails);
        String refreshToken = jwtService.generateRefreshToken(userIdentifier);
        saveRefreshToken(employee, refreshToken);

        return buildLoginResponse(employee, accessToken, refreshToken);
    }

    // ── Current user profile ──────────────────────────────────────────────────

    public Employee getCurrentEmployee(Long employeeId) {
        return employeeRepository.findById(employeeId)
                .orElseThrow(() -> new AppException(ErrorCode.EMPLOYEE_NOT_FOUND));
    }

    // ── Admin password verification (for sensitive operations) ───────────────

    /**
     * Verifies that the supplied username/password match an active ADMIN account.
     * Delegates to {@link #verifyAdminPassword(String, String, String)} with default localhost IP.
     */
    public void verifyAdminPassword(String username, String password) {
        verifyAdminPassword(username, password, AppConstants.DEFAULT_CLIENT_IP);
    }

    /**
     * Verifies that the supplied username/password match an active ADMIN account,
     * enforcing rate-limiting per client IP and username.
     * Throws AppException(INVALID_CREDENTIALS) if wrong password or disabled account.
     * Throws AppException(ACCESS_DENIED) if the account exists but is not ADMIN.
     * Throws AppException(RATE_LIMIT_EXCEEDED) if too many failed attempts occurred.
     */
    public void verifyAdminPassword(String username, String password, String clientIp) {
        // Enforce rate limiting before performing authentication checks
        loginRateLimiter.checkRateLimit(clientIp, username);

        try {
            Authentication auth = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(username, password)
            );
            CustomUserDetails ud = (CustomUserDetails) auth.getPrincipal();
            String roleName = ud.getEmployee().getRole().getName();
            if (!RoleConstants.ADMIN.equals(roleName) && !"ADMIN".equals(roleName)) {
                loginRateLimiter.recordFailedAttempt(clientIp, username);
                throw new AppException(ErrorCode.ACCESS_DENIED);
            }
            // Clear failed attempt tracking on successful admin verification
            loginRateLimiter.recordSuccessfulLogin(clientIp, username);
        } catch (BadCredentialsException | DisabledException e) {
            loginRateLimiter.recordFailedAttempt(clientIp, username);
            throw new AppException(ErrorCode.INVALID_CREDENTIALS);
        }
    }


    // ── Helpers ───────────────────────────────────────────────────────────────

    private void saveRefreshToken(Employee employee, String token) {
        long expiryMs = appProperties.getJwt().getRefreshTokenExpiryMs();
        RefreshToken rt = RefreshToken.builder()
                .employee(employee)
                .token(token)
                .expiresAt(LocalDateTime.now().plusSeconds(expiryMs / 1000))
                .build();
        refreshTokenRepository.save(rt);
    }

    private LoginResponse buildLoginResponse(
            Employee employee, String accessToken, String refreshToken) {
        com.ritham.erp.module.branch.entity.Branch branch = employee.getBranch();
        String roleName = employee.getRole() != null ? employee.getRole().getName() : null;
        boolean isGlobalAdmin = (RoleConstants.ADMIN.equals(roleName) || "ADMIN".equals(roleName)) && branch == null;

        return LoginResponse.builder()
                .employeeId(employee.getId())
                .employeeCode(employee.getEmployeeCode())
                .fullName(employee.getFullName())
                .username(employee.getUsername() != null ? employee.getUsername() : employee.getMobileNumber())
                .role(employee.getRole().getName())
                .branchId(branch != null ? branch.getId() : null)
                .branchName(branch != null ? branch.getName() : (isGlobalAdmin ? "All Branches (Global)" : null))
                .branchCode(branch != null ? branch.getBranchCode() : (isGlobalAdmin ? "GLOBAL" : null))
                .isGlobalAdmin(isGlobalAdmin)
                .accessToken(accessToken)
                .refreshToken(refreshToken)
                .accessTokenExpiresInMs(appProperties.getJwt().getAccessTokenExpiryMs())
                .build();
    }
}
