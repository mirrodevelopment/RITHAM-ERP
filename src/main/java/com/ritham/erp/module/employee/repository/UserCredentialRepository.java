package com.ritham.erp.module.employee.repository;

import com.ritham.erp.module.employee.entity.UserCredential;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface UserCredentialRepository extends JpaRepository<UserCredential, Long> {

    Optional<UserCredential> findByEmployeeId(Long employeeId);

    Optional<UserCredential> findByUsernameIgnoreCase(String username);

    List<UserCredential> findAllByEmployeeIdIn(Collection<Long> employeeIds);

    @Query("""
        SELECT uc FROM UserCredential uc
        JOIN FETCH uc.employee e
        JOIN FETCH e.role r
        WHERE uc.isQuickLogin = true
          AND e.isActive = true
        ORDER BY uc.quickLoginOrder ASC, uc.id ASC
    """)
    List<UserCredential> findActiveQuickLoginAccounts();

    @Query("""
        SELECT uc FROM UserCredential uc
        JOIN FETCH uc.employee e
        JOIN FETCH e.role r
        WHERE uc.isQuickLogin = true
          AND e.isActive = true
          AND (e.id = :employeeId OR LOWER(uc.username) = LOWER(:username))
    """)
    Optional<UserCredential> findQuickLoginTarget(
            @Param("employeeId") Long employeeId,
            @Param("username") String username);
}
