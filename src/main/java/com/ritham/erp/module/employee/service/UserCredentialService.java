package com.ritham.erp.module.employee.service;

import com.ritham.erp.common.constants.RoleConstants;
import com.ritham.erp.module.auth.dto.QuickLoginAccountResponse;
import com.ritham.erp.module.employee.dto.PasswordRevealResponse;
import com.ritham.erp.module.employee.entity.Employee;
import com.ritham.erp.module.employee.entity.UserCredential;
import com.ritham.erp.module.employee.repository.UserCredentialRepository;
import com.ritham.erp.security.PasswordVaultService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Manages rows in the dedicated {@code user_credentials} table:
 * username synchronization, encrypted current &amp; previous password storage,
 * and Quick Login metadata lookup.
 */
@Service
@RequiredArgsConstructor
public class UserCredentialService {

    private final UserCredentialRepository userCredentialRepository;
    private final PasswordVaultService passwordVaultService;

    @Transactional
    public UserCredential ensureCredentialRecord(Employee employee) {
        return userCredentialRepository.findByEmployeeId(employee.getId())
                .orElseGet(() -> {
                    String uname = resolveUsername(employee);
                    UserCredential created = UserCredential.builder()
                            .employee(employee)
                            .username(uname)
                            .displayLabel(resolveDefaultDisplayLabel(employee))
                            .roleTone(resolveRoleTone(employee))
                            .isQuickLogin(false)
                            .quickLoginOrder(100)
                            .encryptedPassword(employee.getEncryptedPassword())
                            .build();
                    return userCredentialRepository.save(created);
                });
    }

    @Transactional
    public void recordInitialCredential(Employee employee, String rawPassword) {
        UserCredential uc = ensureCredentialRecord(employee);
        uc.setUsername(resolveUsername(employee));
        if (rawPassword != null && !rawPassword.isBlank()) {
            uc.setEncryptedPassword(passwordVaultService.encrypt(rawPassword));
            uc.setPasswordUpdatedAt(LocalDateTime.now());
        }
        userCredentialRepository.save(uc);
    }

    @Transactional
    public void recordPasswordChange(Employee employee, String newRawPassword) {
        UserCredential uc = ensureCredentialRecord(employee);
        uc.setUsername(resolveUsername(employee));
        if (newRawPassword != null && !newRawPassword.isBlank()) {
            String previousCipher = uc.getEncryptedPassword();
            if (previousCipher != null && !previousCipher.isBlank()) {
                String previousPlain = passwordVaultService.decrypt(previousCipher);
                if (previousPlain == null || !previousPlain.equals(newRawPassword)) {
                    uc.setEncryptedOldPassword(previousCipher);
                }
            }
            uc.setEncryptedPassword(passwordVaultService.encrypt(newRawPassword));
            uc.setPasswordUpdatedAt(LocalDateTime.now());
        }
        userCredentialRepository.save(uc);
    }

    @Transactional
    public void syncUsername(Employee employee) {
        UserCredential uc = ensureCredentialRecord(employee);
        uc.setUsername(resolveUsername(employee));
        userCredentialRepository.save(uc);
    }

    @Transactional
    public void captureOnVerifiedLogin(Employee employee, String rawPassword) {
        if (rawPassword == null || rawPassword.isBlank()) return;
        UserCredential uc = ensureCredentialRecord(employee);
        if (uc.getEncryptedPassword() == null || uc.getEncryptedPassword().isBlank()) {
            uc.setEncryptedPassword(passwordVaultService.encrypt(rawPassword));
            uc.setUsername(resolveUsername(employee));
            uc.setPasswordUpdatedAt(LocalDateTime.now());
            userCredentialRepository.save(uc);
        }
    }

    @Transactional(readOnly = true)
    public Map<Long, UserCredential> findMapByEmployeeIds(Collection<Long> employeeIds) {
        if (employeeIds == null || employeeIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<UserCredential> list = userCredentialRepository.findAllByEmployeeIdIn(employeeIds);
        Map<Long, UserCredential> map = new HashMap<>();
        for (UserCredential uc : list) {
            if (uc != null && uc.getEmployee() != null && uc.getEmployee().getId() != null) {
                map.put(uc.getEmployee().getId(), uc);
            }
        }
        return map;
    }

    @Transactional(readOnly = true)
    public Optional<UserCredential> findByEmployeeId(Long employeeId) {
        return employeeId != null ? userCredentialRepository.findByEmployeeId(employeeId) : Optional.empty();
    }

    @Transactional(readOnly = true)
    public PasswordRevealResponse buildRevealResponse(Employee employee) {
        UserCredential uc = userCredentialRepository.findByEmployeeId(employee.getId()).orElse(null);
        String activeCipher = uc != null && uc.getEncryptedPassword() != null
                ? uc.getEncryptedPassword()
                : employee.getEncryptedPassword();
        String prevCipher = uc != null ? uc.getEncryptedOldPassword() : null;

        String currentPlain = activeCipher != null ? passwordVaultService.decrypt(activeCipher) : null;
        String previousPlain = prevCipher != null ? passwordVaultService.decrypt(prevCipher) : null;

        return PasswordRevealResponse.builder()
                .employeeId(employee.getId())
                .employeeCode(employee.getEmployeeCode())
                .fullName(employee.getFullName())
                .username(uc != null && uc.getUsername() != null ? uc.getUsername() : employee.getUsername())
                .currentPassword(currentPlain)
                .previousPassword(previousPlain)
                .oldPassword(currentPlain)
                .build();
    }

    @Transactional(readOnly = true)
    public List<QuickLoginAccountResponse> getActiveQuickLoginAccounts() {
        List<UserCredential> rows = userCredentialRepository.findActiveQuickLoginAccounts();
        List<QuickLoginAccountResponse> result = new ArrayList<>();
        for (UserCredential uc : rows) {
            Employee emp = uc.getEmployee();
            if (emp == null) continue;
            String label = (uc.getDisplayLabel() != null && !uc.getDisplayLabel().isBlank())
                    ? uc.getDisplayLabel()
                    : emp.getFullName();
            String username = resolveUsername(emp, uc);
            String roleName = emp.getRole() != null ? emp.getRole().getName() : null;
            String tone = (uc.getRoleTone() != null && !uc.getRoleTone().isBlank())
                    ? uc.getRoleTone()
                    : resolveRoleTone(emp);
            result.add(QuickLoginAccountResponse.builder()
                    .employeeId(emp.getId())
                    .username(username)
                    .fullName(emp.getFullName())
                    .displayLabel(label)
                    .role(roleName)
                    .roleTone(tone)
                    .initials(computeInitials(label, username))
                    .build());
        }
        return result;
    }

    @Transactional(readOnly = true)
    public Optional<UserCredential> findQuickLoginTarget(Long employeeId, String username) {
        String cleanUser = username != null ? username.trim() : "";
        return userCredentialRepository.findQuickLoginTarget(employeeId, cleanUser);
    }

    public String decryptPassword(UserCredential uc) {
        if (uc == null || uc.getEncryptedPassword() == null || uc.getEncryptedPassword().isBlank()) {
            return null;
        }
        return passwordVaultService.decrypt(uc.getEncryptedPassword());
    }

    private String resolveUsername(Employee emp) {
        return resolveUsername(emp, null);
    }

    private String resolveUsername(Employee emp, UserCredential uc) {
        if (emp.getUsername() != null && !emp.getUsername().isBlank()) {
            return emp.getUsername().trim();
        }
        if (uc != null && uc.getUsername() != null && !uc.getUsername().isBlank()) {
            return uc.getUsername().trim();
        }
        return emp.getMobileNumber();
    }

    private String resolveDefaultDisplayLabel(Employee emp) {
        return emp.getFullName() != null && !emp.getFullName().isBlank() ? emp.getFullName().trim() : emp.getEmployeeCode();
    }

    private String resolveRoleTone(Employee emp) {
        String r = emp.getRole() != null ? emp.getRole().getName() : "";
        if (RoleConstants.ADMIN.equals(r)) return "admin";
        if (RoleConstants.RECEPTION.equals(r)) return "reception";
        if (RoleConstants.PRODUCTION_EMPLOYEE.equals(r)) return "production";
        if (RoleConstants.OPERATIONS_MANAGER.equals(r)) return "manager";
        return "staff";
    }

    private String computeInitials(String label, String username) {
        String src = (label != null && !label.isBlank()) ? label.trim() : (username != null ? username.trim() : "U");
        String[] parts = src.split("[\\s._-]+");
        if (parts.length >= 2 && !parts[0].isEmpty() && !parts[1].isEmpty()) {
            return ("" + parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase(Locale.ROOT);
        }
        return src.substring(0, Math.min(2, src.length())).toUpperCase(Locale.ROOT);
    }
}
