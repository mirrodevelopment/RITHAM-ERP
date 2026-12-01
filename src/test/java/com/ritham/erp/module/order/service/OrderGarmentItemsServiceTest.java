package com.ritham.erp.module.order.service;

import com.ritham.erp.common.exception.AppException;
import com.ritham.erp.common.exception.ErrorCode;
import com.ritham.erp.common.response.PageResponse;
import com.ritham.erp.module.branch.entity.Branch;
import com.ritham.erp.module.branch.repository.BranchRepository;
import com.ritham.erp.module.customer.entity.Customer;
import com.ritham.erp.module.customer.repository.CustomerRepository;
import com.ritham.erp.module.customer.service.CustomerMeasurementService;
import com.ritham.erp.module.order.dto.*;
import com.ritham.erp.module.order.entity.CustomerOrder;
import com.ritham.erp.module.order.entity.OrderGarmentItem;
import com.ritham.erp.module.order.entity.OrderMeasurement;
import com.ritham.erp.module.order.repository.CustomerOrderRepository;
import com.ritham.erp.module.order.repository.OrderGarmentItemRepository;
import com.ritham.erp.module.order.repository.OrderMeasurementRepository;
import com.ritham.erp.module.order.repository.OrderPaymentRepository;
import com.ritham.erp.module.production.repository.ProductionStageRepository;
import com.ritham.erp.security.BranchContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class OrderGarmentItemsServiceTest {

    @Mock private CustomerOrderRepository orderRepository;
    @Mock private CustomerRepository customerRepository;
    @Mock private OrderMeasurementRepository orderMeasurementRepository;
    @Mock private OrderPaymentRepository orderPaymentRepository;
    @Mock private CustomerMeasurementService customerMeasurementService;
    @Mock private BranchRepository branchRepository;
    @Mock private ProductionStageRepository productionStageRepository;
    @Mock private OrderGarmentItemRepository orderGarmentItemRepository;

    @Spy private OrderMapper orderMapper = new OrderMapper();
    @Spy private ObjectMapper objectMapper = new ObjectMapper();

    private OrderService orderService;
    private Branch defaultBranch;
    private Customer testCustomer;

    @BeforeEach
    void setUp() {
        BranchContext.clear();
        orderService = new OrderService(
                orderRepository,
                customerRepository,
                orderMeasurementRepository,
                orderPaymentRepository,
                customerMeasurementService,
                branchRepository,
                orderMapper,
                objectMapper,
                productionStageRepository,
                orderGarmentItemRepository
        );
        defaultBranch = Branch.builder().id(1L).branchCode("BR-01").name("Main Branch").build();
        testCustomer = Customer.builder()
                .customerMobile("9876543210")
                .customerName("Kavya")
                .totalOrders(0)
                .build();
    }

    @AfterEach
    void tearDown() {
        BranchContext.clear();
    }

    @Test
    @DisplayName("createOrder saves per-garment quantity & distinct unit prices and derives total when omitted")
    void createOrderPersistsPerUnitPricesAndDerivesTotal() {
        CreateOrderRequest req = new CreateOrderRequest();
        req.setCustomerMobile("9876543210");
        req.setDeliveryDate(LocalDateTime.now().plusDays(4));
        req.setGarmentTypes(List.of("BLOUSE", "CHUDI"));
        req.setLining("Pure Silk Cotton");
        req.setWorkType("hand_work");
        req.setGarmentItems(List.of(
                new GarmentItemRequest("blouse", 2, List.of(new BigDecimal("650"), new BigDecimal("1150"))),
                new GarmentItemRequest("CHUDI", 1, List.of(new BigDecimal("900")))
        ));
        req.setAdvanceAmount(new BigDecimal("1000"));

        when(customerRepository.findByCustomerMobile("9876543210")).thenReturn(Optional.of(testCustomer));
        when(branchRepository.findById(1L)).thenReturn(Optional.of(defaultBranch));
        when(orderRepository.getNextOrderSequenceValue()).thenReturn(42L);
        when(orderRepository.existsByOrderNumber(anyString())).thenReturn(false);
        when(orderRepository.save(any(CustomerOrder.class))).thenAnswer(inv -> {
            CustomerOrder o = inv.getArgument(0);
            o.setId(101L);
            return o;
        });
        when(orderMeasurementRepository.save(any(OrderMeasurement.class))).thenAnswer(inv -> inv.getArgument(0));
        when(orderGarmentItemRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));

        OrderResponse res = orderService.createOrder(req);

        assertNotNull(res);
        assertEquals("Pure Silk Cotton", res.getLining());
        assertEquals("HAND_WORK", res.getWorkType());
        assertEquals(new BigDecimal("2700.00"), res.getTotalAmount());
        assertEquals(new BigDecimal("1700.00"), res.getBalanceAmount());
        assertNotNull(res.getGarmentItems());
        assertEquals(2, res.getGarmentItems().size());
        assertEquals("BLOUSE", res.getGarmentItems().get(0).getGarmentType());
        assertEquals(2, res.getGarmentItems().get(0).getQuantity());
        assertEquals(List.of(new BigDecimal("650.00"), new BigDecimal("1150.00")), res.getGarmentItems().get(0).getUnitPrices());
        assertEquals(new BigDecimal("1800.00"), res.getGarmentItems().get(0).getSubtotalAmount());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<OrderGarmentItem>> captor = ArgumentCaptor.forClass(List.class);
        verify(orderGarmentItemRepository).saveAll(captor.capture());
        List<OrderGarmentItem> savedRows = captor.getValue();
        assertEquals(2, savedRows.size());
        assertEquals(101L, savedRows.get(0).getOrderId());
        assertEquals(new BigDecimal("1800.00"), savedRows.get(0).getSubtotalAmount());
        assertEquals(new BigDecimal("900.00"), savedRows.get(1).getSubtotalAmount());
    }

    @Test
    @DisplayName("createOrder rejects negative unit prices and out-of-range quantities")
    void createOrderRejectsInvalidUnitPricing() {
        when(customerRepository.findByCustomerMobile("9876543210")).thenReturn(Optional.of(testCustomer));

        CreateOrderRequest negReq = new CreateOrderRequest();
        negReq.setCustomerMobile("9876543210");
        negReq.setDeliveryDate(LocalDateTime.now().plusDays(3));
        negReq.setTotalAmount(new BigDecimal("500"));
        negReq.setGarmentItems(List.of(
                new GarmentItemRequest("BLOUSE", 2, List.of(new BigDecimal("500"), new BigDecimal("-10")))
        ));
        AppException negEx = assertThrows(AppException.class, () -> orderService.createOrder(negReq));
        assertEquals(ErrorCode.VALIDATION_FAILED, negEx.getErrorCode());

        CreateOrderRequest badQtyReq = new CreateOrderRequest();
        badQtyReq.setCustomerMobile("9876543210");
        badQtyReq.setDeliveryDate(LocalDateTime.now().plusDays(3));
        badQtyReq.setTotalAmount(new BigDecimal("500"));
        badQtyReq.setGarmentItems(List.of(
                new GarmentItemRequest("BLOUSE", 0, List.of())
        ));
        AppException qtyEx = assertThrows(AppException.class, () -> orderService.createOrder(badQtyReq));
        assertEquals(ErrorCode.VALIDATION_FAILED, qtyEx.getErrorCode());
    }

    @Test
    @DisplayName("getOrderById and getOrders hydrate garmentItems cleanly without N+1 queries")
    void getOrderAndListHydrateGarmentItems() {
        CustomerOrder order = CustomerOrder.builder()
                .id(55L)
                .orderNumber("ORD-20261130-0055")
                .customerMobile("9876543210")
                .status(OrderService.STATUS_PENDING)
                .paymentStatus(OrderService.PAYMENT_STATUS_PENDING)
                .totalAmount(new BigDecimal("2100.00"))
                .discountAmount(BigDecimal.ZERO)
                .advanceAmount(BigDecimal.ZERO)
                .paidAmount(BigDecimal.ZERO)
                .garmentType("BLOUSE, LEHENGA")
                .branch(defaultBranch)
                .build();

        OrderGarmentItem row1 = OrderGarmentItem.builder()
                .id(1L).orderId(55L).garmentType("BLOUSE").quantity(2)
                .unitPricesJson("[500.00, 700.00]").subtotalAmount(new BigDecimal("1200.00"))
                .build();
        OrderGarmentItem row2 = OrderGarmentItem.builder()
                .id(2L).orderId(55L).garmentType("LEHENGA").quantity(1)
                .unitPricesJson("[900.00]").subtotalAmount(new BigDecimal("900.00"))
                .build();

        when(orderRepository.findById(55L)).thenReturn(Optional.of(order));
        when(customerRepository.findByCustomerMobile("9876543210")).thenReturn(Optional.of(testCustomer));
        when(orderMeasurementRepository.findAllByOrderIdOrderByIdAsc(55L)).thenReturn(List.of());
        when(orderMeasurementRepository.findByOrderId(55L)).thenReturn(Optional.empty());
        when(orderPaymentRepository.findByOrderIdOrderByPaymentDateAsc(55L)).thenReturn(List.of());
        when(orderGarmentItemRepository.findAllByOrderIdOrderByIdAsc(55L)).thenReturn(List.of(row1, row2));

        OrderResponse single = orderService.getOrderById(55L);
        assertNotNull(single.getGarmentItems());
        assertEquals(2, single.getGarmentItems().size());
        assertEquals(2, single.getGarmentItems().get(0).getQuantity());
        assertEquals(List.of(new BigDecimal("500.00"), new BigDecimal("700.00")),
                single.getGarmentItems().get(0).getUnitPrices());

        Pageable pageable = PageRequest.of(0, 10);
        Page<CustomerOrder> page = new PageImpl<>(List.of(order), pageable, 1);
        when(orderRepository.searchScoped(isNull(), eq(""), eq(pageable))).thenReturn(page);
        when(customerRepository.findAllByCustomerMobileIn(anyCollection())).thenReturn(List.of(testCustomer));
        when(orderPaymentRepository.findByOrderIdIn(anyList())).thenReturn(List.of());
        when(orderGarmentItemRepository.findAllByOrderIdInOrderByIdAsc(List.of(55L))).thenReturn(List.of(row1, row2));

        PageResponse<OrderResponse> listRes = orderService.getOrders(null, null, pageable);
        assertEquals(1, listRes.getContent().size());
        assertEquals(2, listRes.getContent().get(0).getGarmentItems().size());
        assertEquals(new BigDecimal("1200.00"),
                listRes.getContent().get(0).getGarmentItems().get(0).getSubtotalAmount());
    }
}
