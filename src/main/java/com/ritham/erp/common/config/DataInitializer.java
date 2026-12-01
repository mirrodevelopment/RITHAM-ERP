package com.ritham.erp.common.config;

import com.ritham.erp.module.customer.repository.CustomerRepository;
import com.ritham.erp.module.employee.repository.DepartmentRepository;
import com.ritham.erp.module.employee.repository.EmployeeRepository;
import com.ritham.erp.module.employee.repository.RoleRepository;
import com.ritham.erp.module.employee.service.UserCredentialService;
import com.ritham.erp.module.order.repository.CustomerOrderRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.Map;

/**
 * Runs on application startup after Flyway database migrations.
 *
 * Responsibilities:
 * <ul>
 *   <li>Encodes any {@code ENCODE_ON_STARTUP} password placeholders from config and syncs {@code user_credentials}.</li>
 *   <li>Ensures every employee has a corresponding record in {@code user_credentials}.</li>
 *   <li>Logs startup summary of native database records.</li>
 * </ul>
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class DataInitializer implements CommandLineRunner {

    private final EmployeeRepository      employeeRepository;
    private final RoleRepository          roleRepository;
    private final DepartmentRepository    departmentRepository;
    private final CustomerRepository      customerRepository;
    private final CustomerOrderRepository customerOrderRepository;
    private final UserCredentialService   userCredentialService;
    private final AppProperties           appProperties;
    private final PasswordEncoder         passwordEncoder;

    @Override
    @Transactional
    public void run(String... args) {
        initSystemCredentials();
        logStartupSummary();
    }

    private void initSystemCredentials() {
        Map<String, String> bootstrapPasswords = (appProperties != null && appProperties.getBootstrap() != null)
                ? appProperties.getBootstrap().getDefaultPasswords()
                : Map.of();

        for (Map.Entry<String, String> entry : bootstrapPasswords.entrySet()) {
            encodeAndSyncByEmployeeCode(entry.getKey(), entry.getValue());
        }

        // Ensure every employee has a row in user_credentials
        employeeRepository.findAll().forEach(userCredentialService::ensureCredentialRecord);
        employeeRepository.flush();
        log.info("Database user credentials verified on startup.");
    }

    /**
     * Resolves initial passwords strictly by database {@code employee_code} + externalized config,
     * preserving any user-customized usernames or passwords across restarts.
     */
    private void encodeAndSyncByEmployeeCode(String employeeCode, String configuredInitialPassword) {
        if (employeeCode == null || configuredInitialPassword == null || configuredInitialPassword.isBlank()) {
            return;
        }
        employeeRepository.findByEmployeeCode(employeeCode).ifPresent(e -> {
            String hash = e.getPasswordHash();
            if (hash == null || (!hash.startsWith("$2a$") && !hash.startsWith("$2b$"))) {
                e.setPasswordHash(passwordEncoder.encode(configuredInitialPassword));
                employeeRepository.saveAndFlush(e);
                userCredentialService.recordInitialCredential(e, configuredInitialPassword);
                log.info("Encoded startup credentials into user_credentials for {}", employeeCode);
                return;
            }

            var existingCred = userCredentialService.ensureCredentialRecord(e);
            if ((existingCred.getEncryptedPassword() == null || existingCred.getEncryptedPassword().isBlank())
                    && passwordEncoder.matches(configuredInitialPassword, hash)) {
                userCredentialService.recordInitialCredential(e, configuredInitialPassword);
                log.info("Backfilled user_credentials vault from DB hash match for {}", employeeCode);
            }
        });
    }

    private void logStartupSummary() {
        long roleCount       = roleRepository.count();
        long departmentCount = departmentRepository.count();
        long employeeCount   = employeeRepository.count();
        long customerCount   = customerRepository.count();
        long orderCount      = customerOrderRepository.count();

        log.info("📊 Native Database Summary — Roles: {} | Departments: {} | Employees: {} | Customers: {} | Orders: {}",
                roleCount, departmentCount, employeeCount, customerCount, orderCount);
        log.info("🚀 Ritham ERP started successfully. API base: /api");
    }
}
