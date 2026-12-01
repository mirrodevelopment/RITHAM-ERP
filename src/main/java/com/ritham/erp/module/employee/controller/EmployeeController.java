package com.ritham.erp.module.employee.controller;

import com.ritham.erp.common.response.ApiResponse;
import com.ritham.erp.common.response.PageResponse;
import com.ritham.erp.module.employee.dto.*;
import com.ritham.erp.module.employee.service.EmployeeService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/employees")
@RequiredArgsConstructor
public class EmployeeController {

    private final EmployeeService employeeService;
    private final com.ritham.erp.module.auth.AuthService authService;

    @GetMapping
    public ResponseEntity<ApiResponse<PageResponse<EmployeeResponse>>> getEmployees(
            @RequestParam(required = false) String search,
            @RequestParam(defaultValue = "false") boolean dashboardOnly,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "id") String sortBy,
            @RequestParam(defaultValue = "desc") String sortDir) {
        Pageable pageable = com.ritham.erp.common.util.PaginationUtils.safePageRequest(
                page, size, sortBy, sortDir,
                com.ritham.erp.common.util.PaginationUtils.EMPLOYEE_SORT_FIELDS, "id");
        PageResponse<EmployeeResponse> response = employeeService.getEmployees(search, dashboardOnly, pageable);
        return ResponseEntity.ok(ApiResponse.success(response));
    }

    @GetMapping("/{id}")
    public ResponseEntity<ApiResponse<EmployeeResponse>> getEmployeeById(@PathVariable Long id) {
        EmployeeResponse employee = employeeService.getEmployeeById(id);
        return ResponseEntity.ok(ApiResponse.success(employee));
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<EmployeeResponse>> createEmployee(
            @Valid @RequestBody CreateEmployeeRequest request) {
        EmployeeResponse created = employeeService.createEmployee(request);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success("Employee created successfully", created));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<EmployeeResponse>> updateEmployee(
            @PathVariable Long id,
            @Valid @RequestBody UpdateEmployeeRequest request) {
        EmployeeResponse updated = employeeService.updateEmployee(id, request);
        return ResponseEntity.ok(ApiResponse.success("Employee updated successfully", updated));
    }

    @PutMapping("/{id}/password")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<Void>> updatePassword(
            @PathVariable Long id,
            @Valid @RequestBody UpdatePasswordRequest request) {
        employeeService.updatePassword(id, request);
        return ResponseEntity.ok(ApiResponse.success("Password updated successfully"));
    }

    @GetMapping("/{id}/reveal-password")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<PasswordRevealResponse>> revealOldPassword(@PathVariable Long id) {
        return ResponseEntity.ok(ApiResponse.success(employeeService.revealOldPassword(id)));
    }

    @PutMapping("/{id}/credentials")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<AccountCredentialsResponse>> updateAccountCredentials(
            @PathVariable Long id,
            @Valid @RequestBody UpdateAccountCredentialsRequest request,
            @org.springframework.security.core.annotation.AuthenticationPrincipal com.ritham.erp.security.CustomUserDetails currentUser) {
        EmployeeResponse updated = employeeService.updateAccountCredentials(id, request);
        boolean isSelf = currentUser != null && currentUser.getEmployeeId().equals(updated.getId());
        com.ritham.erp.module.auth.dto.LoginResponse newSession =
                authService.refreshSessionAfterCredentialChange(updated.getId(), isSelf);
        return ResponseEntity.ok(ApiResponse.success(
                "Account credentials updated successfully",
                AccountCredentialsResponse.builder()
                        .employee(updated)
                        .session(newSession)
                        .build()));
    }

    @PatchMapping("/{id}/status")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<EmployeeResponse>> toggleStatus(@PathVariable Long id) {
        EmployeeResponse updated = employeeService.toggleStatus(id);
        return ResponseEntity.ok(ApiResponse.success("Employee status updated successfully", updated));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteEmployee(@PathVariable Long id) {
        employeeService.deleteEmployee(id);
        return ResponseEntity.ok(ApiResponse.success("Employee deactivated successfully"));
    }

    @GetMapping("/roles")
    public ResponseEntity<ApiResponse<List<RoleResponse>>> getRoles() {
        List<RoleResponse> roles = employeeService.getAllRoles();
        return ResponseEntity.ok(ApiResponse.success(roles));
    }

    @GetMapping("/departments")
    public ResponseEntity<ApiResponse<List<DepartmentResponse>>> getDepartments() {
        List<DepartmentResponse> departments = employeeService.getAllDepartments();
        return ResponseEntity.ok(ApiResponse.success(departments));
    }
}
