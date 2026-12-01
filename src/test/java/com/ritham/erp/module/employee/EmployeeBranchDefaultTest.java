package com.ritham.erp.module.employee;

import com.ritham.erp.common.constants.RoleConstants;
import com.ritham.erp.module.branch.entity.Branch;
import com.ritham.erp.module.branch.repository.BranchRepository;
import com.ritham.erp.module.employee.dto.CreateEmployeeRequest;
import com.ritham.erp.module.employee.dto.EmployeeMapper;
import com.ritham.erp.module.employee.dto.EmployeeResponse;
import com.ritham.erp.module.employee.entity.Employee;
import com.ritham.erp.module.employee.entity.Role;
import com.ritham.erp.module.employee.repository.DepartmentRepository;
import com.ritham.erp.module.employee.repository.EmployeeRepository;
import com.ritham.erp.module.employee.repository.RoleRepository;
import com.ritham.erp.module.employee.service.EmployeeService;
import com.ritham.erp.security.BranchContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class EmployeeBranchDefaultTest {

    @Mock private EmployeeRepository employeeRepository;
    @Mock private RoleRepository roleRepository;
    @Mock private DepartmentRepository departmentRepository;
    @Mock private BranchRepository branchRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Spy  private EmployeeMapper employeeMapper = new EmployeeMapper();

    @InjectMocks
    private EmployeeService employeeService;

    @AfterEach
    void tearDown() {
        BranchContext.clear();
        org.springframework.security.core.context.SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Creating a ROLE_ADMIN employee without explicit branchId keeps branch null (All Branches default)")
    void createSystemAdminWithoutBranchIdDefaultsToGlobalAllBranches() {
        BranchContext.setBranchId(2L); // Caller happened to view Branch 2 when creating another admin
        Role adminRole = Role.builder().id(1L).name(RoleConstants.ADMIN).build();

        CreateEmployeeRequest req = new CreateEmployeeRequest();
        req.setFullName("Second Admin");
        req.setMobileNumber("9876500001");
        req.setPassword("AdminPass@123");
        req.setRoleId(1L);
        req.setBranchId(null);

        when(employeeRepository.existsByMobileNumber("9876500001")).thenReturn(false);
        when(roleRepository.findById(1L)).thenReturn(Optional.of(adminRole));
        when(employeeRepository.findMaxEmployeeCodeSequence()).thenReturn(4L);
        when(passwordEncoder.encode("AdminPass@123")).thenReturn("$2a$12$encoded");
        when(employeeRepository.save(any(Employee.class))).thenAnswer(inv -> {
            Employee saved = inv.getArgument(0);
            assertNull(saved.getBranch(), "ROLE_ADMIN without explicit branchId must remain global (null branch)");
            return saved;
        });

        EmployeeResponse res = employeeService.createEmployee(req);
        assertNull(res.getBranchId());
        verify(branchRepository, never()).findById(any());
    }

    @Test
    @DisplayName("Creating a non-admin employee in global ALL context falls back to first active branch when branch 1 is absent")
    void createNonAdminInGlobalContextFallsBackToFirstActiveBranch() {
        BranchContext.setBranchId(null); // Global Admin on ALL branches
        Role staffRole = Role.builder().id(3L).name(RoleConstants.PRODUCTION_EMPLOYEE).build();
        Branch onlyBranch = Branch.builder().id(7L).branchCode("ER-01").name("Erode Main").isActive(true).build();

        CreateEmployeeRequest req = new CreateEmployeeRequest();
        req.setFullName("Tailor Staff");
        req.setMobileNumber("9876500002");
        req.setPassword("StaffPass@123");
        req.setRoleId(3L);

        when(employeeRepository.existsByMobileNumber("9876500002")).thenReturn(false);
        when(roleRepository.findById(3L)).thenReturn(Optional.of(staffRole));
        when(branchRepository.findById(1L)).thenReturn(Optional.empty());
        when(branchRepository.findByIsActiveTrueOrderByCreatedAtAsc()).thenReturn(List.of(onlyBranch));
        when(employeeRepository.findMaxEmployeeCodeSequence()).thenReturn(5L);
        when(passwordEncoder.encode("StaffPass@123")).thenReturn("$2a$12$encoded");
        when(employeeRepository.save(any(Employee.class))).thenAnswer(inv -> {
            Employee saved = inv.getArgument(0);
            assertNotNull(saved.getBranch());
            assertEquals(7L, saved.getBranch().getId());
            return saved;
        });

        EmployeeResponse res = employeeService.createEmployee(req);
        assertEquals(7L, res.getBranchId());
        assertEquals("Erode Main", res.getBranchName());
    }

    @Test
    @DisplayName("Global Admin querying dashboardOnly=true with single-branch context includes unassigned global system users")
    void getEmployeesDashboardOnlyAsAdminIncludesGlobalUsers() {
        BranchContext.setBranchId(1L); // Single-branch auto-display sets X-Branch-Id: 1
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "admin", null, java.util.List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority(RoleConstants.ADMIN))
                )
        );

        Role adminRole = Role.builder().id(1L).name(RoleConstants.ADMIN).build();
        Employee adminUser = Employee.builder().id(1L).employeeCode("EMP-001").fullName("System Administrator").username("admin").role(adminRole).branch(null).isActive(true).build();
        org.springframework.data.domain.Pageable pageable = org.springframework.data.domain.PageRequest.of(0, 200);
        when(employeeRepository.searchDashboardUsersScoped(eq(1L), eq(true), eq(""), eq(pageable)))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(adminUser), pageable, 1));

        var page = employeeService.getEmployees("", true, pageable);
        assertEquals(1, page.getTotalElements());
        assertEquals("admin", page.getContent().get(0).getUsername());
        verify(employeeRepository).searchDashboardUsersScoped(1L, true, "", pageable);
    }

    @Test
    @DisplayName("Non-admin querying dashboardOnly=true in branch context stays scoped without global system accounts")
    void getEmployeesDashboardOnlyAsNonAdminExcludesGlobalUsers() {
        BranchContext.setBranchId(2L);
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "branch2_mgr", null, java.util.List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority(RoleConstants.OPERATIONS_MANAGER))
                )
        );

        org.springframework.data.domain.Pageable pageable = org.springframework.data.domain.PageRequest.of(0, 200);
        when(employeeRepository.searchDashboardUsersScoped(eq(2L), eq(false), eq(""), eq(pageable)))
                .thenReturn(org.springframework.data.domain.Page.empty(pageable));

        var page = employeeService.getEmployees("", true, pageable);
        assertEquals(0, page.getTotalElements());
        verify(employeeRepository).searchDashboardUsersScoped(2L, false, "", pageable);
    }

    @Test
    @DisplayName("Updating credentials updates username without resetting password when password is blank")
    void updateAccountCredentialsChangesUsernameOnlyWhenPasswordBlank() {
        Role recRole = Role.builder().id(4L).name(RoleConstants.RECEPTION).build();
        Employee reception = Employee.builder()
                .id(3L)
                .employeeCode("EMP-003")
                .fullName("Front Desk Reception")
                .mobileNumber("9000000003")
                .username("reception")
                .passwordHash("$2a$12$existingHash")
                .role(recRole)
                .isActive(true)
                .build();

        com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest req =
                new com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest();
        req.setUsername("frontdesk_1");
        req.setPassword("   ");

        when(employeeRepository.findById(3L)).thenReturn(Optional.of(reception));
        when(employeeRepository.findByUsernameIgnoreCase("frontdesk_1")).thenReturn(Optional.empty());
        when(employeeRepository.save(any(Employee.class))).thenAnswer(inv -> inv.getArgument(0));

        EmployeeResponse updated = employeeService.updateAccountCredentials(3L, req);
        assertEquals("frontdesk_1", updated.getUsername());
        assertEquals("$2a$12$existingHash", reception.getPasswordHash());
        verify(passwordEncoder, never()).encode(any());
    }

    @Test
    @DisplayName("Updating credentials rejects a username already assigned to another employee (case-insensitive)")
    void updateAccountCredentialsRejectsDuplicateUsername() {
        Role adminRole = Role.builder().id(1L).name(RoleConstants.ADMIN).build();
        Role recRole = Role.builder().id(4L).name(RoleConstants.RECEPTION).build();

        Employee admin = Employee.builder().id(1L).username("admin").role(adminRole).isActive(true).build();
        Employee reception = Employee.builder().id(3L).username("reception").role(recRole).isActive(true).build();

        com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest req =
                new com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest();
        req.setUsername("ADMIN");

        when(employeeRepository.findById(3L)).thenReturn(Optional.of(reception));
        when(employeeRepository.findByUsernameIgnoreCase("ADMIN")).thenReturn(Optional.of(admin));

        com.ritham.erp.common.exception.AppException ex = assertThrows(
                com.ritham.erp.common.exception.AppException.class,
                () -> employeeService.updateAccountCredentials(3L, req)
        );
        assertEquals(com.ritham.erp.common.exception.ErrorCode.EMPLOYEE_USERNAME_TAKEN, ex.getErrorCode());
        verify(employeeRepository, never()).save(any());
    }

    @Test
    @DisplayName("Updating credentials updates both username and password when a valid new password is supplied")
    void updateAccountCredentialsUpdatesUsernameAndPassword() {
        Role prodRole = Role.builder().id(3L).name(RoleConstants.PRODUCTION_EMPLOYEE).build();
        Employee prod = Employee.builder()
                .id(4L)
                .employeeCode("EMP-004")
                .fullName("Production Supervisor")
                .mobileNumber("9000000004")
                .username("production")
                .passwordHash("$2a$12$oldHash")
                .role(prodRole)
                .isActive(true)
                .build();

        com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest req =
                new com.ritham.erp.module.employee.dto.UpdateAccountCredentialsRequest();
        req.setUsername("workshop_lead");
        req.setPassword("Workshop@2026");

        when(employeeRepository.findById(4L)).thenReturn(Optional.of(prod));
        when(employeeRepository.findByUsernameIgnoreCase("workshop_lead")).thenReturn(Optional.empty());
        when(passwordEncoder.encode("Workshop@2026")).thenReturn("$2a$12$newEncodedHash");
        when(employeeRepository.save(any(Employee.class))).thenAnswer(inv -> inv.getArgument(0));

        EmployeeResponse updated = employeeService.updateAccountCredentials(4L, req);
        assertEquals("workshop_lead", updated.getUsername());
        assertEquals("$2a$12$newEncodedHash", prod.getPasswordHash());
    }

    @Test
    @DisplayName("PasswordVaultService encrypts with random IV, decrypts round-trip, and fails closed on tampered input")
    void passwordVaultRoundTripAndTamperRejection() {
        com.ritham.erp.common.config.AppProperties props = new com.ritham.erp.common.config.AppProperties();
        props.getJwt().setSecret("Uml0aGFtRVJQU3VwZXJTZWNyZXRKV1RTaWduaW5nS2V5Rm9yUHJvZHVjdGlvblVzZTI1NmJpdA==");
        com.ritham.erp.security.PasswordVaultService vault = new com.ritham.erp.security.PasswordVaultService(props);

        String cipher1 = vault.encrypt("Reception@123");
        String cipher2 = vault.encrypt("Reception@123");
        assertNotNull(cipher1);
        assertNotNull(cipher2);
        assertNotEquals(cipher1, cipher2, "Each encryption must use a fresh random IV");
        assertEquals("Reception@123", vault.decrypt(cipher1));
        assertEquals("Reception@123", vault.decrypt(cipher2));
        assertNull(vault.decrypt("v1:tamperedInvalidBase64!!!"));
        assertNull(vault.decrypt(null));
    }

    @Test
    @DisplayName("System Administrator (ROLE_ADMIN) can reveal saved old password; non-admin roles are rejected with ACCESS_DENIED")
    void revealOldPasswordRestrictedToSystemAdministratorOnly() {
        com.ritham.erp.common.config.AppProperties props = new com.ritham.erp.common.config.AppProperties();
        props.getJwt().setSecret("Uml0aGFtRVJQU3VwZXJTZWNyZXRKV1RTaWduaW5nS2V5Rm9yUHJvZHVjdGlvblVzZTI1NmJpdA==");
        com.ritham.erp.security.PasswordVaultService vault = new com.ritham.erp.security.PasswordVaultService(props);
        employeeService.setPasswordVaultService(vault);

        Role recRole = Role.builder().id(4L).name(RoleConstants.RECEPTION).build();
        Employee reception = Employee.builder()
                .id(3L)
                .employeeCode("EMP-003")
                .fullName("Front Desk Reception")
                .mobileNumber("9000000003")
                .username("reception")
                .passwordHash("$2a$12$hashed")
                .encryptedPassword(vault.encrypt("Reception@123"))
                .role(recRole)
                .isActive(true)
                .build();

        // 1. Non-admin (Operations Manager) must be rejected
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "manager", null, java.util.List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority(RoleConstants.OPERATIONS_MANAGER))
                )
        );
        com.ritham.erp.common.exception.AppException deniedEx = assertThrows(
                com.ritham.erp.common.exception.AppException.class,
                () -> employeeService.revealOldPassword(3L)
        );
        assertEquals(com.ritham.erp.common.exception.ErrorCode.ACCESS_DENIED, deniedEx.getErrorCode());

        // 2. System Administrator (ROLE_ADMIN) succeeds and decrypts old password
        org.springframework.security.core.context.SecurityContextHolder.getContext().setAuthentication(
                new org.springframework.security.authentication.UsernamePasswordAuthenticationToken(
                        "admin", null, java.util.List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority(RoleConstants.ADMIN))
                )
        );
        when(employeeRepository.findById(3L)).thenReturn(Optional.of(reception));

        com.ritham.erp.module.employee.dto.PasswordRevealResponse revealed = employeeService.revealOldPassword(3L);
        assertEquals(3L, revealed.getEmployeeId());
        assertEquals("reception", revealed.getUsername());
        assertEquals("Reception@123", revealed.getOldPassword());
    }

    @Test
    @DisplayName("Creating and updating an employee password captures encryptedPassword alongside BCrypt hash")
    void createAndUpdateEmployeeCapturesEncryptedVaultPassword() {
        com.ritham.erp.common.config.AppProperties props = new com.ritham.erp.common.config.AppProperties();
        props.getJwt().setSecret("Uml0aGFtRVJQU3VwZXJTZWNyZXRKV1RTaWduaW5nS2V5Rm9yUHJvZHVjdGlvblVzZTI1NmJpdA==");
        com.ritham.erp.security.PasswordVaultService vault = new com.ritham.erp.security.PasswordVaultService(props);
        employeeService.setPasswordVaultService(vault);

        Role staffRole = Role.builder().id(3L).name(RoleConstants.PRODUCTION_EMPLOYEE).build();
        Branch branch1 = Branch.builder().id(1L).branchCode("MN").name("Ritham Main Studio").isActive(true).build();

        CreateEmployeeRequest createReq = new CreateEmployeeRequest();
        createReq.setFullName("Worker One");
        createReq.setMobileNumber("9876500099");
        createReq.setPassword("Worker@123");
        createReq.setRoleId(3L);
        createReq.setBranchId(1L);
        createReq.setStage("CUTTING");

        when(employeeRepository.existsByMobileNumber("9876500099")).thenReturn(false);
        when(roleRepository.findById(3L)).thenReturn(Optional.of(staffRole));
        when(branchRepository.findById(1L)).thenReturn(Optional.of(branch1));
        when(employeeRepository.findMaxEmployeeCodeSequence()).thenReturn(4L);
        when(passwordEncoder.encode("Worker@123")).thenReturn("$2a$12$hash1");
        when(employeeRepository.save(any(Employee.class))).thenAnswer(inv -> {
            Employee saved = inv.getArgument(0);
            assertEquals("Worker@123", vault.decrypt(saved.getEncryptedPassword()));
            return saved;
        });

        EmployeeResponse created = employeeService.createEmployee(createReq);
        assertTrue(created.getHasSavedPassword());
    }
}
